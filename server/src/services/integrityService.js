import mongoose from 'mongoose';
import { Seat } from '../models/Seat.js';
import { Hold } from '../models/Hold.js';
import { Order } from '../models/Order.js';
import { Ticket } from '../models/Ticket.js';
import { PaymentLedger } from '../models/PaymentLedger.js';

/**
 * Verifies every hard invariant required by the problem statement directly against MongoDB.
 */
export async function runIntegrityAudit(showId = null) {
  const filter = showId && mongoose.isValidObjectId(showId)
    ? { showId: new mongoose.Types.ObjectId(showId) }
    : {};

  const now = new Date();

  const [
    totalSeats,
    availableSeats,
    heldSeats,
    soldSeats,
    totalTickets,
    duplicateTicketGroups,
    paidOrders,
    chargedLedgers,
    refundedLedgers,
    declinedLedgers,
    activeHolds,
    staleActiveHolds,
  ] = await Promise.all([
    Seat.countDocuments(filter),
    Seat.countDocuments({ ...filter, status: 'available' }),
    Seat.countDocuments({ ...filter, status: 'held' }),
    Seat.countDocuments({ ...filter, status: 'sold' }),
    Ticket.countDocuments(filter),
    Ticket.aggregate([
      { $match: filter },
      { $group: { _id: { showId: '$showId', seatId: '$seatId' }, count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } },
    ]),
    Order.countDocuments({ ...filter, status: 'paid' }),
    PaymentLedger.countDocuments({ ...filter, status: 'charged' }),
    PaymentLedger.countDocuments({ ...filter, status: 'refunded' }),
    PaymentLedger.countDocuments({ ...filter, status: 'declined' }),
    Hold.countDocuments({ ...filter, status: { $in: ['active', 'confirming'] } }),
    Hold.countDocuments({ ...filter, status: 'active', expiresAt: { $lte: now } }),
  ]);

  const paidOrderSeatCountAgg = await Order.aggregate([
    { $match: { ...filter, status: 'paid' } },
    { $project: { seatCount: { $size: '$seatIds' } } },
    { $group: { _id: null, total: { $sum: '$seatCount' } } },
  ]);
  const paidOrderSeatTotal = paidOrderSeatCountAgg[0]?.total || 0;

  const checks = [
    {
      name: 'No duplicate tickets per seat',
      description: 'MongoDB unique index { showId, seatId } prevents double-selling.',
      ok: duplicateTicketGroups.length === 0,
      expected: 0,
      actual: duplicateTicketGroups.length,
    },
    {
      name: 'Sold seats equal issued tickets',
      description: 'Every sold seat maps 1-to-1 to a Ticket document.',
      ok: soldSeats === totalTickets,
      expected: soldSeats,
      actual: totalTickets,
    },
    {
      name: 'Charged payments equal paid orders',
      description: 'Nobody is ever charged without receiving a confirmed order & seats.',
      ok: chargedLedgers === paidOrders,
      expected: paidOrders,
      actual: chargedLedgers,
    },
    {
      name: 'Paid order seat count matches issued tickets',
      description: 'No partial/missing ticket issuance on paid orders.',
      ok: paidOrderSeatTotal === totalTickets,
      expected: totalTickets,
      actual: paidOrderSeatTotal,
    },
    {
      name: 'Seat partition invariant (available + held + sold = total)',
      description: 'No seats lost or double-counted across states.',
      ok: availableSeats + heldSeats + soldSeats === totalSeats,
      expected: totalSeats,
      actual: availableSeats + heldSeats + soldSeats,
    },
  ];

  const allPassed = checks.every((c) => c.ok);

  return {
    allPassed,
    checkedAt: now.toISOString(),
    summary: {
      totalSeats,
      availableSeats,
      heldSeats,
      soldSeats,
      totalTickets,
      paidOrders,
      chargedLedgers,
      refundedLedgers,
      declinedLedgers,
      activeHolds,
      staleActiveHolds,
    },
    checks,
  };
}
