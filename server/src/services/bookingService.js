import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Show } from '../models/Show.js';
import { Seat } from '../models/Seat.js';
import { Hold } from '../models/Hold.js';
import { Order } from '../models/Order.js';
import { Ticket } from '../models/Ticket.js';
import { PaymentLedger } from '../models/PaymentLedger.js';
import { env } from '../config/env.js';
import { AppError, HoldExpiredError, SeatConflictError } from '../utils/errors.js';
import { withTransaction } from '../utils/txRetry.js';
import { chargePayment, refundPayment } from './paymentGateway.js';
import { emitSeatsUpdated } from './socketService.js';

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function makeOrderNumber() {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `CB-${year}-${suffix}`;
}

function makeTicketCode(seatId) {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `TKT-${seatId}-${rand}`;
}

function normalizeSeatForClient(seat, nowMs, viewerUserId) {
  let effectiveStatus = seat.status;
  let heldByMe = false;
  let holdExpiresAt = seat.holdExpiresAt;

  // Lazy read-time expiry: even before the 2s sweeper runs, expired holds show as available
  if (seat.status === 'held') {
    const expMs = seat.holdExpiresAt ? new Date(seat.holdExpiresAt).getTime() : 0;
    if (expMs <= nowMs) {
      effectiveStatus = 'available';
      holdExpiresAt = null;
    } else if (viewerUserId && seat.heldBy === viewerUserId) {
      heldByMe = true;
    }
  }

  return {
    seatId: seat.seatId,
    sectionCode: seat.sectionCode,
    sectionName: seat.sectionName,
    tier: seat.tier,
    row: seat.row,
    number: seat.number,
    price: seat.price,
    rankScore: seat.rankScore,
    status: effectiveStatus,
    heldByMe,
    holdId: effectiveStatus === 'held' && heldByMe ? seat.holdId?.toString() : null,
    holdExpiresAt: effectiveStatus === 'held' ? holdExpiresAt : null,
    version: seat.version,
  };
}

export async function listShowsWithAvailability() {
  const shows = await Show.find().sort({ eventDate: 1 }).lean();
  const now = new Date();

  const results = await Promise.all(
    shows.map(async (show) => {
      const [available, heldActive, sold] = await Promise.all([
        Seat.countDocuments({
          showId: show._id,
          $or: [
            { status: 'available' },
            { status: 'held', holdExpiresAt: { $lte: now } },
          ],
        }),
        Seat.countDocuments({
          showId: show._id,
          status: 'held',
          holdExpiresAt: { $gt: now },
        }),
        Seat.countDocuments({
          showId: show._id,
          status: 'sold',
        }),
      ]);

      const minPrice = show.sections.length
        ? Math.min(...show.sections.map((s) => s.price))
        : 0;
      const maxPrice = show.sections.length
        ? Math.max(...show.sections.map((s) => s.price))
        : 0;

      return {
        ...show,
        id: show._id.toString(),
        minPrice,
        maxPrice,
        counts: {
          total: show.totalSeats,
          available,
          held: heldActive,
          sold,
        },
        status: available === 0 ? 'sold_out' : show.status,
      };
    })
  );

  return results;
}

export async function getShowSeatMap(showIdOrSlug, viewerUserId = null) {
  const query = mongoose.isValidObjectId(showIdOrSlug)
    ? { _id: showIdOrSlug }
    : { slug: showIdOrSlug };

  const show = await Show.findOne(query).lean();
  if (!show) {
    throw new AppError('Concert show not found.', 404, 'SHOW_NOT_FOUND');
  }

  const now = new Date();
  const nowMs = now.getTime();
  const rawSeats = await Seat.find({ showId: show._id })
    .sort({ sectionCode: 1, row: 1, number: 1 })
    .lean();

  let available = 0;
  let held = 0;
  let sold = 0;

  const seats = rawSeats.map((s) => {
    const normalized = normalizeSeatForClient(s, nowMs, viewerUserId);
    if (normalized.status === 'available') available++;
    else if (normalized.status === 'held') held++;
    else sold++;
    return normalized;
  });

  // Also return the viewer's active/confirming hold for this show so reloading preserves their cart
  let activeHold = null;
  if (viewerUserId) {
    const holdDoc = await Hold.findOne({
      showId: show._id,
      userId: viewerUserId,
      status: { $in: ['active', 'confirming'] },
      $or: [
        { status: 'active', expiresAt: { $gt: now } },
        { status: 'confirming', confirmingUntil: { $gt: now } },
      ],
    })
      .sort({ createdAt: -1 })
      .lean();

    if (holdDoc) {
      activeHold = formatHold(holdDoc);
    }
  }

  return {
    show: {
      ...show,
      id: show._id.toString(),
    },
    seats,
    counts: {
      total: show.totalSeats,
      available,
      held,
      sold,
    },
    activeHold,
    serverTime: now.toISOString(),
  };
}

export function formatHold(hold) {
  return {
    id: hold._id.toString(),
    showId: hold.showId.toString(),
    userId: hold.userId,
    userName: hold.userName,
    userEmail: hold.userEmail,
    seatIds: hold.seatIds,
    seats: hold.seatsSnapshot,
    subtotal: hold.subtotal,
    serviceFee: hold.serviceFee,
    totalAmount: hold.totalAmount,
    currency: hold.currency,
    status: hold.status,
    expiresAt: hold.expiresAt,
    originalExpiresAt: hold.originalExpiresAt,
    confirmingUntil: hold.confirmingUntil,
    orderId: hold.orderId ? hold.orderId.toString() : null,
    createdAt: hold.createdAt,
  };
}

/**
 * Picks the best contiguous seats in the same row first, falling back to top-ranked available seats.
 */
export async function suggestBestSeats(showId, count = 2, tier = null) {
  const show = await Show.findById(showId).lean();
  if (!show) throw new AppError('Show not found.', 404, 'SHOW_NOT_FOUND');

  const safeCount = Math.max(1, Math.min(show.maxSeatsPerHold || env.maxSeatsPerHold, Number(count) || 2));
  const now = new Date();

  const filter = {
    showId: show._id,
    $or: [
      { status: 'available' },
      { status: 'held', holdExpiresAt: { $lte: now } },
    ],
  };
  if (tier && ['VIP', 'FLOOR', 'LOWER', 'UPPER'].includes(tier)) {
    filter.tier = tier;
  }

  const freeSeats = await Seat.find(filter)
    .sort({ rankScore: -1, sectionCode: 1, row: 1, number: 1 })
    .lean();

  if (freeSeats.length < safeCount) {
    throw new AppError(
      `Only ${freeSeats.length} seat(s) available${tier ? ` in ${tier}` : ''}.`,
      409,
      'INSUFFICIENT_SEATS'
    );
  }

  // Group by section+row to prefer adjacent seats together
  const rowMap = new Map();
  for (const seat of freeSeats) {
    const key = `${seat.sectionCode}:${seat.row}`;
    if (!rowMap.has(key)) rowMap.set(key, []);
    rowMap.get(key).push(seat);
  }

  let bestBlock = null;
  let bestScore = -Infinity;

  for (const group of rowMap.values()) {
    group.sort((a, b) => a.number - b.number);
    for (let i = 0; i <= group.length - safeCount; i++) {
      const slice = group.slice(i, i + safeCount);
      let contiguous = true;
      for (let j = 1; j < slice.length; j++) {
        if (slice[j].number !== slice[j - 1].number + 1) {
          contiguous = false;
          break;
        }
      }
      if (!contiguous) continue;
      const score = slice.reduce((acc, s) => acc + s.rankScore, 0);
      if (score > bestScore) {
        bestScore = score;
        bestBlock = slice;
      }
    }
  }

  const chosen = bestBlock || freeSeats.slice(0, safeCount);
  return chosen.map((s) => s.seatId);
}

/**
 * ATOMIC ALL-OR-NOTHING SEAT HOLD
 * - Runs inside a MongoDB ACID transaction with automatic TransientTransactionError retry.
 * - Sorts seatIds to avoid lock-ordering deadlocks.
 * - Treats expired holds (holdExpiresAt <= now) as claimable immediately even before the sweeper runs.
 * - If even ONE requested seat is held by someone else or sold, the entire transaction aborts (409 Conflict).
 */
export async function createHold({
  showId,
  seatIds,
  user,
  durationSeconds = null,
}) {
  if (!mongoose.isValidObjectId(showId)) {
    throw new AppError('Invalid showId.', 400, 'INVALID_SHOW_ID');
  }

  const uniqueSeatIds = [...new Set((seatIds || []).map((s) => String(s).trim().toUpperCase()).filter(Boolean))].sort();
  if (uniqueSeatIds.length === 0) {
    throw new AppError('Please select at least one seat to hold.', 400, 'NO_SEATS_SELECTED');
  }

  const show = await Show.findById(showId).lean();
  if (!show) {
    throw new AppError('Concert show not found.', 404, 'SHOW_NOT_FOUND');
  }

  const maxSeats = show.maxSeatsPerHold || env.maxSeatsPerHold;
  if (uniqueSeatIds.length > maxSeats) {
    throw new AppError(`You can hold up to ${maxSeats} seats at a time.`, 400, 'MAX_SEATS_EXCEEDED');
  }

  const holdSeconds =
    durationSeconds != null
      ? Math.max(2, Math.min(600, Number(durationSeconds)))
      : show.holdDurationSeconds || env.holdDurationSeconds;

  const result = await withTransaction(async (session) => {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + holdSeconds * 1000);
    const holdObjectId = new mongoose.Types.ObjectId();

    const claimedSeats = [];
    const conflictingSeats = [];

    for (const seatId of uniqueSeatIds) {
      const updated = await Seat.findOneAndUpdate(
        {
          showId: show._id,
          seatId,
          $or: [
            { status: 'available' },
            { status: 'held', holdExpiresAt: { $lte: now } },
          ],
        },
        {
          $set: {
            status: 'held',
            holdId: holdObjectId,
            heldBy: user.userId,
            holdExpiresAt: expiresAt,
          },
          $inc: { version: 1 },
        },
        { session, new: true }
      );

      if (!updated) {
        conflictingSeats.push(seatId);
      } else {
        claimedSeats.push(updated);
      }
    }

    if (conflictingSeats.length > 0) {
      const currentDocs = await Seat.find(
        { showId: show._id, seatId: { $in: conflictingSeats } },
        null,
        { session }
      ).lean();

      const missing = conflictingSeats.filter(
        (id) => !currentDocs.some((d) => d.seatId === id)
      );
      if (missing.length > 0 && missing.length === conflictingSeats.length) {
        throw new AppError(`Seat(s) not found: ${missing.join(', ')}`, 404, 'SEAT_NOT_FOUND', {
          missingSeats: missing,
        });
      }

      const seatStates = currentDocs.map((d) => ({
        seatId: d.seatId,
        status:
          d.status === 'held' && d.holdExpiresAt && d.holdExpiresAt <= now
            ? 'available'
            : d.status,
      }));

      throw new SeatConflictError(
        `Seat${conflictingSeats.length > 1 ? 's' : ''} ${conflictingSeats.join(', ')} ${conflictingSeats.length > 1 ? 'are' : 'is'} no longer available. Please pick different seat(s).`,
        conflictingSeats,
        seatStates
      );
    }

    const seatsSnapshot = claimedSeats.map((s) => ({
      seatId: s.seatId,
      sectionCode: s.sectionCode,
      sectionName: s.sectionName,
      tier: s.tier,
      row: s.row,
      number: s.number,
      price: s.price,
    }));

    const subtotal = roundMoney(seatsSnapshot.reduce((sum, s) => sum + s.price, 0));
    const serviceFee = roundMoney(subtotal * (show.convenienceFeeRate ?? env.convenienceFeeRate));
    const totalAmount = roundMoney(subtotal + serviceFee);

    // If this user previously held other seats for this show that are still active, keep both valid
    // or let them explicitly release; here we create the new hold cleanly.
    const [hold] = await Hold.create(
      [
        {
          _id: holdObjectId,
          showId: show._id,
          userId: user.userId,
          userName: user.name || 'Guest',
          userEmail: user.email || '',
          seatIds: uniqueSeatIds,
          seatsSnapshot,
          subtotal,
          serviceFee,
          totalAmount,
          currency: show.currency || 'USD',
          status: 'active',
          expiresAt,
          originalExpiresAt: expiresAt,
        },
      ],
      { session }
    );

    return { hold: hold.toObject(), claimedSeats: claimedSeats.map((s) => s.toObject()) };
  });

  emitSeatsUpdated(show._id, {
    event: 'held',
    seatIds: result.hold.seatIds,
    seats: result.claimedSeats.map((s) => ({
      seatId: s.seatId,
      status: 'held',
      holdExpiresAt: s.holdExpiresAt,
      heldBy: s.heldBy,
      version: s.version,
    })),
  });

  return formatHold(result.hold);
}

/**
 * Releases an active hold owned by the caller and returns seats immediately to sale.
 */
export async function releaseHold({ holdId, userId, reason = 'user_released' }) {
  if (!mongoose.isValidObjectId(holdId)) {
    throw new AppError('Invalid holdId.', 400, 'INVALID_HOLD_ID');
  }

  const result = await withTransaction(async (session) => {
    const hold = await Hold.findById(holdId).session(session);
    if (!hold) {
      throw new AppError('Hold not found.', 404, 'HOLD_NOT_FOUND');
    }
    if (hold.userId !== userId) {
      throw new AppError('You do not own this hold.', 403, 'FORBIDDEN');
    }
    if (hold.status === 'confirmed') {
      throw new AppError('This hold has already been paid and confirmed.', 409, 'ALREADY_CONFIRMED');
    }
    if (hold.status === 'confirming') {
      throw new AppError('Payment is currently in progress for this hold.', 409, 'PAYMENT_IN_PROGRESS');
    }
    if (hold.status === 'released' || hold.status === 'expired') {
      return { hold: hold.toObject(), releasedSeatIds: [] };
    }

    hold.status = 'released';
    hold.releaseReason = reason;
    await hold.save({ session });

    const updateRes = await Seat.updateMany(
      {
        showId: hold.showId,
        seatId: { $in: hold.seatIds },
        status: 'held',
        holdId: hold._id,
      },
      {
        $set: {
          status: 'available',
          holdId: null,
          heldBy: null,
          holdExpiresAt: null,
        },
        $inc: { version: 1 },
      },
      { session }
    );

    return {
      hold: hold.toObject(),
      releasedSeatIds: updateRes.modifiedCount > 0 ? hold.seatIds : [],
    };
  });

  if (result.releasedSeatIds.length > 0) {
    emitSeatsUpdated(result.hold.showId, {
      event: 'released',
      seatIds: result.releasedSeatIds,
      seats: result.releasedSeatIds.map((seatId) => ({
        seatId,
        status: 'available',
        holdExpiresAt: null,
        heldBy: null,
      })),
    });
  }

  return formatHold(result.hold);
}

/**
 * THREE-PHASE SAFE PAYMENT & FINALIZATION
 * Guarantees:
 *   1. "A seat can never be sold to two people"
 *      -> Verified via atomic transactions + unique Order.holdId + unique Ticket(showId, seatId).
 *   2. "Nobody should pay for a seat they do not get"
 *      -> Phase 1 atomically locks Hold -> 'confirming' and extends a short grace lease ONLY if hold is still valid.
 *         Expired holds abort with 410 BEFORE touching the payment gateway.
 *      -> Phase 2 calls the payment gateway OUTSIDE any DB transaction (no long-held locks).
 *      -> Phase 3 finalizes seats -> 'sold' and inserts unique Tickets + Order.
 *         If Phase 3 ever fails after a successful charge, an automatic compensating REFUND fires immediately!
 *      -> Idempotency-Key guarantees double clicks / network retries never double-charge.
 */
export async function payForHold({
  holdId,
  user,
  idempotencyKey,
  card = {},
  simulationMode = 'approve',
}) {
  if (!mongoose.isValidObjectId(holdId)) {
    throw new AppError('Invalid holdId.', 400, 'INVALID_HOLD_ID');
  }

  const cleanKey = String(idempotencyKey || '').trim();
  if (!cleanKey || cleanKey.length < 6) {
    throw new AppError('A valid Idempotency-Key header is required for payment.', 400, 'MISSING_IDEMPOTENCY_KEY');
  }

  // Fast idempotency replay check before locking
  const existingLedger = await PaymentLedger.findOne({ idempotencyKey: cleanKey }).lean();
  if (existingLedger) {
    if (existingLedger.userId !== user.userId) {
      throw new AppError('Idempotency key belongs to another user.', 403, 'FORBIDDEN');
    }
    if (existingLedger.status === 'charged' && existingLedger.orderId) {
      const existingOrder = await Order.findById(existingLedger.orderId).lean();
      const tickets = await Ticket.find({ orderId: existingLedger.orderId }).lean();
      return {
        idempotentReplay: true,
        order: formatOrder(existingOrder, tickets),
        ledger: formatLedger(existingLedger),
      };
    }
    if (existingLedger.status === 'declined') {
      throw new AppError(
        existingLedger.reason || 'This payment attempt was previously declined.',
        402,
        'PAYMENT_DECLINED',
        { idempotentReplay: true, ledger: formatLedger(existingLedger) }
      );
    }
    if (existingLedger.status === 'refunded') {
      throw new AppError(
        existingLedger.reason || 'This payment was refunded because seat finalization failed.',
        409,
        'PAYMENT_REFUNDED',
        { idempotentReplay: true, ledger: formatLedger(existingLedger) }
      );
    }
    if (existingLedger.status === 'reserved') {
      throw new AppError(
        'Payment with this Idempotency-Key is already being processed. Please wait.',
        409,
        'PAYMENT_IN_PROGRESS'
      );
    }
  }

  // PHASE 1: Atomically lock the hold and verify all seats before calling payment gateway
  const phase1 = await withTransaction(async (session) => {
    const now = new Date();
    const hold = await Hold.findById(holdId).session(session);
    if (!hold) {
      throw new AppError('Hold not found.', 404, 'HOLD_NOT_FOUND');
    }
    if (hold.userId !== user.userId) {
      throw new AppError('You do not own this hold.', 403, 'FORBIDDEN');
    }
    if (hold.status === 'confirmed') {
      const existingOrder = await Order.findOne({ holdId: hold._id }).session(session).lean();
      if (existingOrder) {
        const tickets = await Ticket.find({ orderId: existingOrder._id }).session(session).lean();
        return { alreadyConfirmed: true, existingOrder, tickets };
      }
      throw new AppError('Hold is already confirmed.', 409, 'ALREADY_CONFIRMED');
    }
    if (hold.status === 'released') {
      throw new AppError('This hold was already released.', 410, 'HOLD_RELEASED');
    }
    if (hold.status === 'expired' || hold.expiresAt <= now) {
      // Mark expired if not already swept
      if (hold.status === 'active') {
        hold.status = 'expired';
        hold.releaseReason = 'expired_before_payment';
        await hold.save({ session });
        await Seat.updateMany(
          { showId: hold.showId, seatId: { $in: hold.seatIds }, status: 'held', holdId: hold._id },
          {
            $set: { status: 'available', holdId: null, heldBy: null, holdExpiresAt: null },
            $inc: { version: 1 },
          },
          { session }
        );
      }
      throw new HoldExpiredError('Your hold expired before payment started. No amount was charged.');
    }
    if (hold.status === 'confirming') {
      throw new AppError(
        'Another payment request is already processing for this hold.',
        409,
        'PAYMENT_IN_PROGRESS'
      );
    }

    // Verify EVERY single seat still belongs to this hold and has not expired
    const graceUntil = new Date(
      Math.max(hold.expiresAt.getTime(), now.getTime() + env.paymentGraceSeconds * 1000)
    );

    const seatUpdate = await Seat.updateMany(
      {
        showId: hold.showId,
        seatId: { $in: hold.seatIds },
        status: 'held',
        holdId: hold._id,
        heldBy: user.userId,
        holdExpiresAt: { $gt: now },
      },
      {
        $set: { holdExpiresAt: graceUntil },
        $inc: { version: 1 },
      },
      { session }
    );

    if (seatUpdate.modifiedCount !== hold.seatIds.length) {
      throw new HoldExpiredError(
        'One or more held seats are no longer reserved for you. No amount was charged.'
      );
    }

    hold.status = 'confirming';
    hold.confirmingUntil = graceUntil;
    hold.expiresAt = graceUntil;
    await hold.save({ session });

    // Reserve unique idempotency ledger entry atomically
    let ledger;
    try {
      [ledger] = await PaymentLedger.create(
        [
          {
            idempotencyKey: cleanKey,
            showId: hold.showId,
            holdId: hold._id,
            userId: user.userId,
            amount: hold.totalAmount,
            currency: hold.currency,
            cardLast4: String(card.number || '').replace(/\D/g, '').slice(-4) || '4242',
            simulationMode,
            status: 'reserved',
          },
        ],
        { session }
      );
    } catch (err) {
      if (err.code === 11000) {
        throw new AppError(
          'Duplicate payment attempt detected. Please wait for the original request.',
          409,
          'PAYMENT_IN_PROGRESS'
        );
      }
      throw err;
    }

    return {
      alreadyConfirmed: false,
      hold: hold.toObject(),
      ledgerId: ledger._id,
    };
  });

  if (phase1.alreadyConfirmed) {
    return {
      idempotentReplay: true,
      order: formatOrder(phase1.existingOrder, phase1.tickets),
    };
  }

  const lockedHold = phase1.hold;

  // PHASE 2: External payment gateway call (outside DB transaction)
  const charge = await chargePayment({
    amount: lockedHold.totalAmount,
    currency: lockedHold.currency,
    cardNumber: card.number || '',
    idempotencyKey: cleanKey,
    simulationMode,
  });

  // Payment declined -> Restore hold to 'active' (if original timer still has time) or expire cleanly
  if (!charge.ok) {
    const restoreResult = await withTransaction(async (session) => {
      const now = new Date();
      const hold = await Hold.findById(lockedHold._id).session(session);
      const ledger = await PaymentLedger.findById(phase1.ledgerId).session(session);

      if (ledger) {
        ledger.status = 'declined';
        ledger.cardBrand = charge.brand;
        ledger.cardLast4 = charge.last4;
        ledger.reason = charge.reason;
        await ledger.save({ session });
      }

      const originalExp = hold.originalExpiresAt;
      if (originalExp > now) {
        hold.status = 'active';
        hold.expiresAt = originalExp;
        hold.confirmingUntil = null;
        await hold.save({ session });

        await Seat.updateMany(
          { showId: hold.showId, seatId: { $in: hold.seatIds }, status: 'held', holdId: hold._id },
          { $set: { holdExpiresAt: originalExp }, $inc: { version: 1 } },
          { session }
        );
        return { expired: false, hold: hold.toObject(), ledger: ledger?.toObject() };
      } else {
        hold.status = 'expired';
        hold.confirmingUntil = null;
        hold.releaseReason = 'expired_after_decline';
        await hold.save({ session });

        await Seat.updateMany(
          { showId: hold.showId, seatId: { $in: hold.seatIds }, status: 'held', holdId: hold._id },
          {
            $set: { status: 'available', holdId: null, heldBy: null, holdExpiresAt: null },
            $inc: { version: 1 },
          },
          { session }
        );
        return { expired: true, hold: hold.toObject(), ledger: ledger?.toObject() };
      }
    });

    if (restoreResult.expired) {
      emitSeatsUpdated(lockedHold.showId, {
        event: 'expired',
        seatIds: lockedHold.seatIds,
        seats: lockedHold.seatIds.map((seatId) => ({
          seatId,
          status: 'available',
          holdExpiresAt: null,
          heldBy: null,
        })),
      });
    }

    throw new AppError(
      restoreResult.expired
        ? `${charge.reason} Your hold timer has also ended, so those seats went back on sale.`
        : `${charge.reason} Your seats remain held so you can retry payment.`,
      402,
      'PAYMENT_DECLINED',
      {
        holdExpired: restoreResult.expired,
        hold: formatHold(restoreResult.hold),
        ledger: formatLedger(restoreResult.ledger),
      }
    );
  }

  // PHASE 3: Finalize seats -> sold, create unique Order + Tickets, mark ledger charged
  try {
    const finalized = await withTransaction(async (session) => {
      // Optional fault-injection to prove our compensating auto-refund works live
      if (charge.simulatePostChargeFailure) {
        throw new AppError(
          'Simulated post-charge database failure before seat finalization.',
          500,
          'SIMULATED_FINALIZE_FAILURE'
        );
      }

      const now = new Date();
      const hold = await Hold.findOneAndUpdate(
        {
          _id: lockedHold._id,
          status: 'confirming',
          userId: user.userId,
        },
        {
          $set: {
            status: 'confirmed',
            confirmingUntil: null,
          },
        },
        { session, new: true }
      );

      if (!hold) {
        throw new AppError(
          'Hold left confirming state before finalization.',
          409,
          'FINALIZE_STATE_CONFLICT'
        );
      }

      const orderId = new mongoose.Types.ObjectId();

      const seatUpdate = await Seat.updateMany(
        {
          showId: hold.showId,
          seatId: { $in: hold.seatIds },
          status: 'held',
          holdId: hold._id,
          heldBy: user.userId,
        },
        {
          $set: {
            status: 'sold',
            orderId,
            soldTo: user.userId,
            soldAt: now,
            holdId: null,
            heldBy: null,
            holdExpiresAt: null,
          },
          $inc: { version: 1 },
        },
        { session }
      );

      if (seatUpdate.modifiedCount !== hold.seatIds.length) {
        throw new AppError(
          'Seat ownership check failed during finalization.',
          409,
          'SEAT_OWNERSHIP_LOST'
        );
      }

      const ticketsToInsert = hold.seatsSnapshot.map((s) => ({
        showId: hold.showId,
        seatId: s.seatId,
        orderId,
        userId: user.userId,
        ticketCode: makeTicketCode(s.seatId),
        sectionCode: s.sectionCode,
        sectionName: s.sectionName,
        tier: s.tier,
        row: s.row,
        number: s.number,
        price: s.price,
        issuedAt: now,
      }));

      // Hard MongoDB unique index { showId: 1, seatId: 1 } protects this insert
      const insertedTickets = await Ticket.insertMany(ticketsToInsert, { session, ordered: true });
      const codeBySeat = new Map(insertedTickets.map((t) => [t.seatId, t.ticketCode]));

      const [order] = await Order.create(
        [
          {
            _id: orderId,
            orderNumber: makeOrderNumber(),
            showId: hold.showId,
            holdId: hold._id,
            userId: user.userId,
            userName: user.name || hold.userName,
            userEmail: user.email || hold.userEmail,
            seatIds: hold.seatIds,
            seatsSnapshot: hold.seatsSnapshot.map((s) => ({
              ...s,
              ticketCode: codeBySeat.get(s.seatId) || '',
            })),
            subtotal: hold.subtotal,
            serviceFee: hold.serviceFee,
            totalAmount: hold.totalAmount,
            currency: hold.currency,
            status: 'paid',
            idempotencyKey: cleanKey,
            paymentGatewayRef: charge.gatewayRef,
            cardBrand: charge.brand,
            cardLast4: charge.last4,
            paidAt: now,
          },
        ],
        { session }
      );

      hold.orderId = order._id;
      await hold.save({ session });

      const ledger = await PaymentLedger.findByIdAndUpdate(
        phase1.ledgerId,
        {
          $set: {
            status: 'charged',
            orderId: order._id,
            gatewayRef: charge.gatewayRef,
            cardBrand: charge.brand,
            cardLast4: charge.last4,
            reason: null,
          },
        },
        { session, new: true }
      );

      return {
        order: order.toObject(),
        tickets: insertedTickets.map((t) => t.toObject()),
        ledger: ledger.toObject(),
      };
    });

    emitSeatsUpdated(lockedHold.showId, {
      event: 'sold',
      seatIds: lockedHold.seatIds,
      seats: lockedHold.seatIds.map((seatId) => ({
        seatId,
        status: 'sold',
        holdExpiresAt: null,
        heldBy: null,
      })),
    });

    return {
      idempotentReplay: false,
      order: formatOrder(finalized.order, finalized.tickets),
      ledger: formatLedger(finalized.ledger),
    };
  } catch (finalizeErr) {
    // COMPENSATING ACTION: Payment succeeded on gateway, but seat finalization failed.
    // Issue an IMMEDIATE automatic refund so nobody EVER pays for a seat they do not get!
    const refund = await refundPayment({
      gatewayRef: charge.gatewayRef,
      amount: lockedHold.totalAmount,
      reason: finalizeErr.message || 'Seat finalization failed after charge',
    });

    await withTransaction(async (session) => {
      await PaymentLedger.findByIdAndUpdate(
        phase1.ledgerId,
        {
          $set: {
            status: 'refunded',
            gatewayRef: charge.gatewayRef,
            refundRef: refund.refundRef,
            cardBrand: charge.brand,
            cardLast4: charge.last4,
            reason: `Auto-refunded (${refund.refundRef}): ${finalizeErr.message}`,
          },
        },
        { session }
      );

      await Hold.findOneAndUpdate(
        { _id: lockedHold._id, status: 'confirming' },
        {
          $set: {
            status: 'failed',
            confirmingUntil: null,
            releaseReason: 'auto_refunded_finalize_error',
          },
        },
        { session }
      );

      await Seat.updateMany(
        {
          showId: lockedHold.showId,
          seatId: { $in: lockedHold.seatIds },
          status: 'held',
          holdId: lockedHold._id,
        },
        {
          $set: { status: 'available', holdId: null, heldBy: null, holdExpiresAt: null },
          $inc: { version: 1 },
        },
        { session }
      );
    });

    emitSeatsUpdated(lockedHold.showId, {
      event: 'released',
      seatIds: lockedHold.seatIds,
      seats: lockedHold.seatIds.map((seatId) => ({
        seatId,
        status: 'available',
        holdExpiresAt: null,
        heldBy: null,
      })),
    });

    throw new AppError(
      `Seat confirmation failed after authorization, so we automatically refunded $${lockedHold.totalAmount.toFixed(2)} (Ref: ${refund.refundRef}). You were NOT charged for any seat you didn't receive.`,
      409,
      'PAYMENT_AUTO_REFUNDED',
      {
        refundRef: refund.refundRef,
        gatewayRef: charge.gatewayRef,
        amountRefunded: lockedHold.totalAmount,
      }
    );
  }
}

export async function getUserOrders(userId) {
  const orders = await Order.find({ userId })
    .sort({ createdAt: -1 })
    .populate('showId', 'title artist venue city eventDate doorsOpen accent accentSecondary badge')
    .lean();

  const orderIds = orders.map((o) => o._id);
  const tickets = await Ticket.find({ orderId: { $in: orderIds } }).lean();
  const ticketsByOrder = new Map();
  for (const t of tickets) {
    const k = t.orderId.toString();
    if (!ticketsByOrder.has(k)) ticketsByOrder.set(k, []);
    ticketsByOrder.get(k).push(t);
  }

  return orders.map((o) => ({
    ...formatOrder(o, ticketsByOrder.get(o._id.toString()) || []),
    show: o.showId
      ? {
          id: o.showId._id.toString(),
          title: o.showId.title,
          artist: o.showId.artist,
          venue: o.showId.venue,
          city: o.showId.city,
          eventDate: o.showId.eventDate,
          doorsOpen: o.showId.doorsOpen,
          accent: o.showId.accent,
          accentSecondary: o.showId.accentSecondary,
        }
      : null,
  }));
}

export async function getUserActiveHolds(userId) {
  const now = new Date();
  const holds = await Hold.find({
    userId,
    status: { $in: ['active', 'confirming'] },
    $or: [
      { status: 'active', expiresAt: { $gt: now } },
      { status: 'confirming', confirmingUntil: { $gt: now } },
    ],
  })
    .sort({ expiresAt: 1 })
    .lean();

  return holds.map(formatHold);
}

export async function getUserPaymentLedger(userId) {
  const entries = await PaymentLedger.find({ userId })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  return entries.map(formatLedger);
}

function formatOrder(order, tickets = []) {
  return {
    id: order._id.toString(),
    orderNumber: order.orderNumber,
    showId: order.showId?._id ? order.showId._id.toString() : order.showId.toString(),
    holdId: order.holdId.toString(),
    userId: order.userId,
    userName: order.userName,
    userEmail: order.userEmail,
    seatIds: order.seatIds,
    seats: order.seatsSnapshot,
    subtotal: order.subtotal,
    serviceFee: order.serviceFee,
    totalAmount: order.totalAmount,
    currency: order.currency,
    status: order.status,
    paymentGatewayRef: order.paymentGatewayRef,
    cardBrand: order.cardBrand,
    cardLast4: order.cardLast4,
    paidAt: order.paidAt,
    tickets: tickets.map((t) => ({
      id: t._id.toString(),
      seatId: t.seatId,
      ticketCode: t.ticketCode,
      sectionName: t.sectionName,
      tier: t.tier,
      row: t.row,
      number: t.number,
      price: t.price,
      issuedAt: t.issuedAt,
    })),
  };
}

function formatLedger(entry) {
  if (!entry) return null;
  return {
    id: entry._id.toString(),
    idempotencyKey: entry.idempotencyKey,
    holdId: entry.holdId?.toString(),
    orderId: entry.orderId?.toString() || null,
    amount: entry.amount,
    currency: entry.currency,
    cardBrand: entry.cardBrand,
    cardLast4: entry.cardLast4,
    simulationMode: entry.simulationMode,
    status: entry.status,
    gatewayRef: entry.gatewayRef,
    refundRef: entry.refundRef,
    reason: entry.reason,
    createdAt: entry.createdAt,
  };
}

/**
 * ACTIVE BACKGROUND EXPIRY SWEEPER
 * Finds expired active holds (and stale confirming holds whose grace window ended),
 * atomically marks them expired, resets only their matching held seats to 'available',
 * and pushes live updates to all connected browsers.
 */
let sweeperTimer = null;
let sweeperRunning = false;

export async function expireStaleHolds() {
  if (sweeperRunning) return 0;
  sweeperRunning = true;
  let expiredCount = 0;

  try {
    const now = new Date();
    const staleHolds = await Hold.find({
      $or: [
        { status: 'active', expiresAt: { $lte: now } },
        { status: 'confirming', confirmingUntil: { $lte: now } },
      ],
    })
      .select('_id showId seatIds status')
      .limit(100)
      .lean();

    for (const candidate of staleHolds) {
      try {
        const res = await withTransaction(async (session) => {
          const locked = await Hold.findOneAndUpdate(
            {
              _id: candidate._id,
              $or: [
                { status: 'active', expiresAt: { $lte: new Date() } },
                { status: 'confirming', confirmingUntil: { $lte: new Date() } },
              ],
            },
            {
              $set: {
                status: 'expired',
                confirmingUntil: null,
                releaseReason:
                  candidate.status === 'confirming'
                    ? 'payment_grace_expired'
                    : 'hold_ttl_expired',
              },
            },
            { session, new: true }
          );

          if (!locked) return null;

          const seatRes = await Seat.updateMany(
            {
              showId: locked.showId,
              seatId: { $in: locked.seatIds },
              status: 'held',
              holdId: locked._id,
            },
            {
              $set: {
                status: 'available',
                holdId: null,
                heldBy: null,
                holdExpiresAt: null,
              },
              $inc: { version: 1 },
            },
            { session }
          );

          return {
            showId: locked.showId,
            seatIds: locked.seatIds,
            modifiedCount: seatRes.modifiedCount,
          };
        });

        if (res && res.modifiedCount > 0) {
          expiredCount++;
          emitSeatsUpdated(res.showId, {
            event: 'expired',
            seatIds: res.seatIds,
            seats: res.seatIds.map((seatId) => ({
              seatId,
              status: 'available',
              holdExpiresAt: null,
              heldBy: null,
            })),
          });
        }
      } catch (err) {
        console.error('[Sweeper] Error expiring hold', candidate._id, err.message);
      }
    }
  } finally {
    sweeperRunning = false;
  }

  return expiredCount;
}

export function startHoldExpirySweeper() {
  if (sweeperTimer) return;
  sweeperTimer = setInterval(() => {
    expireStaleHolds().catch((err) => {
      console.error('[Sweeper] Sweep cycle failed:', err.message);
    });
  }, env.sweepIntervalMs);
  if (typeof sweeperTimer.unref === 'function') {
    sweeperTimer.unref();
  }
  console.log(`[Sweeper] Hold expiry monitor running every ${env.sweepIntervalMs}ms`);
}

export function stopHoldExpirySweeper() {
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}
