import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedShowsIfEmpty } from '../src/services/seedService.js';
import {
  createHold,
  expireStaleHolds,
  payForHold,
  releaseHold,
} from '../src/services/bookingService.js';
import { runIntegrityAudit } from '../src/services/integrityService.js';
import { Show } from '../src/models/Show.js';
import { Seat } from '../src/models/Seat.js';
import { Ticket } from '../src/models/Ticket.js';
import { Order } from '../src/models/Order.js';
import { PaymentLedger } from '../src/models/PaymentLedger.js';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function makeUser(label) {
  return {
    userId: `test_${label}_${crypto.randomBytes(4).toString('hex')}`,
    name: `Buyer ${label}`,
    email: `${label.toLowerCase()}@test.stagepass.local`,
  };
}

async function runTests() {
  console.log('\n=== Concert Seat Booking Concurrency & Invariant Suite ===\n');
  await connectDatabase();
  await seedShowsIfEmpty();

  const show = await Show.findOne().sort({ eventDate: 1 }).lean();
  assert.ok(show, 'Seeded show must exist');
  const seats = await Seat.find({ showId: show._id }).sort({ seatId: 1 }).lean();
  assert.ok(seats.length >= 20, 'Show must have at least 20 seeded seats');

  // TEST 1: 50 simultaneous buyers racing for the EXACT SAME single seat
  const hotSeat = seats[0].seatId;
  console.log(`[Test 1] 50 concurrent buyers racing for single seat ${hotSeat}...`);
  const racers = Array.from({ length: 50 }, (_, i) => makeUser(`Racer${i + 1}`));
  const raceResults = await Promise.allSettled(
    racers.map((u) => createHold({ showId: show._id.toString(), seatIds: [hotSeat], user: u }))
  );

  const winners = raceResults
    .map((r, i) => ({ r, user: racers[i] }))
    .filter(({ r }) => r.status === 'fulfilled');
  const losers = raceResults.filter((r) => r.status === 'rejected');

  assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${winners.length}`);
  assert.equal(losers.length, 49, `Expected exactly 49 losers, got ${losers.length}`);
  for (const l of losers) {
    assert.equal(l.reason.statusCode, 409, `Expected 409 conflict, got ${l.reason.statusCode}`);
  }
  console.log(`  PASS: 1 winner (${winners[0].user.name}), 49 clean 409 conflicts.`);

  // TEST 2: Idempotent payment double-submit (two simultaneous pay calls with SAME Idempotency-Key)
  const winnerHold = winners[0].r.value;
  const winnerUser = winners[0].user;
  const idemKey = `idem_${crypto.randomUUID()}`;
  console.log(`[Test 2] Concurrent duplicate payment submit with same Idempotency-Key...`);
  const dupPayResults = await Promise.allSettled([
    payForHold({ holdId: winnerHold.id, user: winnerUser, idempotencyKey: idemKey }),
    payForHold({ holdId: winnerHold.id, user: winnerUser, idempotencyKey: idemKey }),
  ]);
  const fulfilledPays = dupPayResults.filter((r) => r.status === 'fulfilled');
  assert.ok(fulfilledPays.length >= 1, 'At least one payment attempt must succeed');
  const orderCountForHold = await Order.countDocuments({ holdId: winnerHold.id });
  const ticketCountForSeat = await Ticket.countDocuments({ showId: show._id, seatId: hotSeat });
  const chargedForKey = await PaymentLedger.countDocuments({ idempotencyKey: idemKey, status: 'charged' });
  assert.equal(orderCountForHold, 1, 'Exactly 1 order must exist for the hold');
  assert.equal(ticketCountForSeat, 1, 'Exactly 1 ticket must exist for the seat');
  assert.equal(chargedForKey, 1, 'Exactly 1 charge ledger entry must exist');
  console.log(`  PASS: Exactly 1 order, 1 ticket, 1 charge despite concurrent duplicate submit.`);

  // TEST 3: Overlapping multi-seat batch holds (all-or-nothing)
  const batchA = [seats[1].seatId, seats[2].seatId, seats[3].seatId];
  const batchB = [seats[2].seatId, seats[3].seatId, seats[4].seatId];
  console.log(`[Test 3] Concurrent overlapping batch holds (${batchA.join(',')} vs ${batchB.join(',')})...`);
  const batchRes = await Promise.allSettled([
    createHold({ showId: show._id.toString(), seatIds: batchA, user: makeUser('BatchA') }),
    createHold({ showId: show._id.toString(), seatIds: batchB, user: makeUser('BatchB') }),
  ]);
  const batchWinners = batchRes.filter((r) => r.status === 'fulfilled');
  assert.equal(batchWinners.length, 1, 'Exactly one overlapping batch should win atomically');
  const loserSeatIds = batchRes[0].status === 'fulfilled' ? [seats[4].seatId] : [seats[1].seatId];
  const loserSeatDoc = await Seat.findOne({ showId: show._id, seatId: loserSeatIds[0] }).lean();
  assert.equal(loserSeatDoc.status, 'available', 'Losing batch must leave non-overlapping seat completely free (all-or-nothing)');
  // Clean up winning batch
  const winningBatchUser = batchWinners[0].value.userId;
  await releaseHold({ holdId: batchWinners[0].value.id, userId: winningBatchUser });
  console.log(`  PASS: All-or-nothing preserved — losing batch held 0 seats.`);

  // TEST 4: Hold expiry + refusing payment on expired hold
  const expSeat = seats[5].seatId;
  const expUser = makeUser('SlowBuyer');
  console.log(`[Test 4] Hold expiry (2s TTL) + payment rejected with 410 Gone...`);
  const shortHold = await createHold({
    showId: show._id.toString(),
    seatIds: [expSeat],
    user: expUser,
    durationSeconds: 2,
  });
  await sleep(2300);

  let expPayErr = null;
  try {
    await payForHold({
      holdId: shortHold.id,
      user: expUser,
      idempotencyKey: `expired_${crypto.randomUUID()}`,
    });
  } catch (err) {
    expPayErr = err;
  }
  assert.ok(expPayErr, 'Payment on expired hold must fail');
  assert.equal(expPayErr.statusCode, 410, `Expected 410 Gone, got ${expPayErr.statusCode}`);
  await expireStaleHolds();
  const afterExpSeat = await Seat.findOne({ showId: show._id, seatId: expSeat }).lean();
  assert.equal(afterExpSeat.status, 'available', 'Expired seat must return to available');
  const expiredLedgerCharged = await PaymentLedger.countDocuments({ holdId: shortHold.id, status: 'charged' });
  assert.equal(expiredLedgerCharged, 0, 'Expired hold must never be charged');
  console.log(`  PASS: Expired hold rejected (410), $0 charged, seat back on sale.`);

  // TEST 5: Declined payment keeps hold alive so user can retry safely
  const retrySeat = seats[6].seatId;
  const retryUser = makeUser('RetryBuyer');
  console.log(`[Test 5] Declined card leaves hold active, retry succeeds...`);
  const retryHold = await createHold({
    showId: show._id.toString(),
    seatIds: [retrySeat],
    user: retryUser,
    durationSeconds: 60,
  });
  let declineErr = null;
  try {
    await payForHold({
      holdId: retryHold.id,
      user: retryUser,
      idempotencyKey: `dec_${crypto.randomUUID()}`,
      simulationMode: 'decline',
    });
  } catch (err) {
    declineErr = err;
  }
  assert.ok(declineErr && declineErr.statusCode === 402, 'Declined payment should return 402');
  const afterDeclinePay = await payForHold({
    holdId: retryHold.id,
    user: retryUser,
    idempotencyKey: `ok_${crypto.randomUUID()}`,
    simulationMode: 'approve',
  });
  assert.equal(afterDeclinePay.order.status, 'paid', 'Retry payment should succeed');
  console.log(`  PASS: Declined attempt charged $0, seats stayed held, retry issued ticket.`);

  // TEST 6: Post-charge failure triggers automatic compensating refund
  const crashSeat = seats[7].seatId;
  const crashUser = makeUser('CrashBuyer');
  console.log(`[Test 6] Post-charge DB failure triggers automatic refund...`);
  const crashHold = await createHold({
    showId: show._id.toString(),
    seatIds: [crashSeat],
    user: crashUser,
    durationSeconds: 60,
  });
  let crashErr = null;
  try {
    await payForHold({
      holdId: crashHold.id,
      user: crashUser,
      idempotencyKey: `crash_${crypto.randomUUID()}`,
      simulationMode: 'crash_after_charge',
    });
  } catch (err) {
    crashErr = err;
  }
  assert.ok(crashErr && crashErr.code === 'PAYMENT_AUTO_REFUNDED', 'Should report auto-refund');
  const refundedLedger = await PaymentLedger.findOne({ holdId: crashHold.id }).lean();
  assert.equal(refundedLedger.status, 'refunded', 'Ledger entry must be marked refunded');
  assert.ok(refundedLedger.refundRef, 'Refund reference must be recorded');
  const afterCrashSeat = await Seat.findOne({ showId: show._id, seatId: crashSeat }).lean();
  assert.equal(afterCrashSeat.status, 'available', 'Seat must return to available after refund');
  console.log(`  PASS: Auto-refund issued (${refundedLedger.refundRef}), seat freed.`);

  // TEST 7: Full MongoDB Invariant Audit
  console.log(`[Test 7] Running MongoDB integrity audit...`);
  const audit = await runIntegrityAudit(show._id.toString());
  for (const c of audit.checks) {
    console.log(`  ${c.ok ? 'PASS' : 'FAIL'}: ${c.name} (expected=${c.expected}, actual=${c.actual})`);
    assert.ok(c.ok, `Integrity check failed: ${c.name}`);
  }

  console.log('\nALL 7 CONCURRENCY & SAFETY TESTS PASSED!\n');
  await disconnectDatabase();
}

runTests().catch(async (err) => {
  console.error('\nTEST FAILED:', err);
  await disconnectDatabase();
  process.exit(1);
});
