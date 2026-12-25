import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { Seat } from '../models/Seat.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { createHold, payForHold, releaseHold } from '../services/bookingService.js';
import { runIntegrityAudit } from '../services/integrityService.js';

const router = Router();

// Always expose read-only integrity check for ops monitoring
router.get('/integrity', async (req, res, next) => {
  try {
    const showId = req.query.showId ? String(req.query.showId) : null;
    const report = await runIntegrityAudit(showId);
    res.json(report);
  } catch (err) {
    next(err);
  }
});

const stressSchema = z.object({
  showId: z.string().min(1),
  seatId: z.string().optional(),
  concurrency: z.number().int().min(5).max(100).default(40),
  completeWinnerPayment: z.boolean().default(true),
  releaseIfUnpaid: z.boolean().default(false),
});

/**
 * Fires N simultaneous buyers at the EXACT SAME seat inside MongoDB ACID transactions
 * and returns exact winner/loser counts + live integrity verification.
 */
router.post('/lab/stress-test', async (req, res, next) => {
  if (!env.enableLabEndpoints) {
    return next(new AppError('Lab endpoints are disabled in this environment.', 403, 'FORBIDDEN'));
  }

  try {
    const body = stressSchema.parse(req.body);
    const now = new Date();

    let targetSeatId = body.seatId ? body.seatId.trim().toUpperCase() : null;
    if (!targetSeatId) {
      const candidate = await Seat.findOne({
        showId: body.showId,
        $or: [
          { status: 'available' },
          { status: 'held', holdExpiresAt: { $lte: now } },
        ],
      })
        .sort({ rankScore: 1 }) // pick a back seat so VIP seats remain easy for manual demos
        .lean();

      if (!candidate) {
        throw new AppError('No available seats left on this show to stress test.', 409, 'NO_AVAILABLE_SEATS');
      }
      targetSeatId = candidate.seatId;
    }

    const startTime = Date.now();
    const attempts = Array.from({ length: body.concurrency }, (_, i) => {
      const botUser = {
        userId: `loadtest_${crypto.randomBytes(4).toString('hex')}_${i + 1}`,
        name: `Stress Bot #${i + 1}`,
        email: `bot${i + 1}@stress.stagepass.local`,
      };

      const t0 = Date.now();
      return createHold({
        showId: body.showId,
        seatIds: [targetSeatId],
        user: botUser,
        durationSeconds: 30,
      })
        .then((hold) => ({
          ok: true,
          bot: botUser,
          hold,
          latencyMs: Date.now() - t0,
        }))
        .catch((err) => ({
          ok: false,
          bot: botUser,
          statusCode: err.statusCode || 500,
          code: err.code || 'ERROR',
          error: err.message,
          latencyMs: Date.now() - t0,
        }));
    });

    const settled = await Promise.all(attempts);
    const holdPhaseMs = Date.now() - startTime;

    const winners = settled.filter((r) => r.ok);
    const losers = settled.filter((r) => !r.ok);
    const conflictCount = losers.filter((r) => r.statusCode === 409).length;
    const otherErrorCount = losers.length - conflictCount;

    let paymentOutcome = null;
    if (winners.length === 1) {
      const winner = winners[0];
      if (body.completeWinnerPayment) {
        const payRes = await payForHold({
          holdId: winner.hold.id,
          user: winner.bot,
          idempotencyKey: `stress_${crypto.randomUUID()}`,
          card: { number: '4242424242424242' },
          simulationMode: 'approve',
        });
        paymentOutcome = {
          action: 'paid',
          orderNumber: payRes.order.orderNumber,
          ticketCode: payRes.order.tickets?.[0]?.ticketCode || null,
        };
      } else if (body.releaseIfUnpaid) {
        await releaseHold({
          holdId: winner.hold.id,
          userId: winner.bot.userId,
          reason: 'stress_test_cleanup',
        });
        paymentOutcome = { action: 'released' };
      }
    }

    const integrity = await runIntegrityAudit(body.showId);
    const latencies = settled.map((s) => s.latencyMs).sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const p99 = latencies[Math.floor(latencies.length * 0.99)] || 0;

    res.json({
      seatId: targetSeatId,
      concurrency: body.concurrency,
      holdPhaseMs,
      totalMs: Date.now() - startTime,
      winners: winners.length,
      conflicts409: conflictCount,
      otherErrors: otherErrorCount,
      winnerName: winners[0]?.bot.name || null,
      doubleHoldPrevented: winners.length <= 1,
      paymentOutcome,
      latency: { p50, p95, p99, max: latencies[latencies.length - 1] || 0 },
      integrity,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
