import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import {
  createHold,
  getUserActiveHolds,
  getUserOrders,
  getUserPaymentLedger,
  payForHold,
  releaseHold,
} from '../services/bookingService.js';

const router = Router();

const holdSchema = z.object({
  seatIds: z.array(z.string().min(1)).min(1, 'Select at least one seat.').max(10),
  durationSeconds: z.number().int().min(2).max(600).optional(),
});

const paySchema = z.object({
  card: z
    .object({
      holderName: z.string().max(80).optional(),
      number: z.string().max(25).optional(),
      expiry: z.string().max(10).optional(),
      cvc: z.string().max(6).optional(),
    })
    .optional(),
  simulationMode: z
    .enum(['approve', 'decline', 'slow', 'crash_after_charge'])
    .optional()
    .default('approve'),
});

// Hold one or more seats atomically (all-or-nothing)
router.post('/shows/:showId/holds', requireAuth, async (req, res, next) => {
  try {
    const body = holdSchema.parse(req.body);
    const hold = await createHold({
      showId: req.params.showId,
      seatIds: body.seatIds,
      user: req.user,
      durationSeconds: body.durationSeconds ?? null,
    });
    res.status(201).json({ hold, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

// Release a hold early
router.delete('/holds/:holdId', requireAuth, async (req, res, next) => {
  try {
    const hold = await releaseHold({
      holdId: req.params.holdId,
      userId: req.user.userId,
    });
    res.json({ hold, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

// Pay for an active hold (3-phase atomic lock -> gateway -> finalize/auto-refund)
router.post('/holds/:holdId/pay', requireAuth, async (req, res, next) => {
  try {
    const body = paySchema.parse(req.body || {});
    const idempotencyKey =
      req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || '';

    const result = await payForHold({
      holdId: req.params.holdId,
      user: req.user,
      idempotencyKey: String(idempotencyKey),
      card: body.card || {},
      simulationMode: body.simulationMode,
    });

    res.status(200).json({ ...result, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

// Authenticated user's active holds, orders/tickets, and payment ledger
router.get('/me/holds', requireAuth, async (req, res, next) => {
  try {
    const holds = await getUserActiveHolds(req.user.userId);
    res.json({ holds, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

router.get('/me/orders', requireAuth, async (req, res, next) => {
  try {
    const [orders, ledger] = await Promise.all([
      getUserOrders(req.user.userId),
      getUserPaymentLedger(req.user.userId),
    ]);
    res.json({ orders, ledger });
  } catch (err) {
    next(err);
  }
});

export default router;
