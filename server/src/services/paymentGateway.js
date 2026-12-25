import crypto from 'node:crypto';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function detectBrand(cardNumber = '') {
  const digits = String(cardNumber).replace(/\D/g, '');
  if (digits.startsWith('4')) return 'VISA';
  if (digits.startsWith('5')) return 'MASTERCARD';
  if (digits.startsWith('3')) return 'AMEX';
  return 'CARD';
}

/**
 * Simulated payment gateway designed to mirror Stripe-like PaymentIntent semantics
 * (idempotency key, authorization reference, decline codes, latency, and refunds).
 */
export async function chargePayment({
  amount,
  currency = 'USD',
  cardNumber = '',
  idempotencyKey,
  simulationMode = 'approve',
}) {
  const digits = String(cardNumber).replace(/\D/g, '');
  const last4 = digits.slice(-4) || '4242';
  const brand = detectBrand(digits);

  // Realistic network latency (longer in "slow" mode to verify payment grace lock)
  if (simulationMode === 'slow') {
    await sleep(3500);
  } else {
    await sleep(350 + Math.floor(Math.random() * 250));
  }

  // Also trigger decline for Stripe-style failing test card ending in 0002
  if (simulationMode === 'decline' || digits.endsWith('0002')) {
    return {
      ok: false,
      gatewayRef: null,
      brand,
      last4,
      reason: 'Card was declined by issuer (insufficient funds). No amount was charged.',
      code: 'CARD_DECLINED',
    };
  }

  const gatewayRef = `pay_${crypto.randomBytes(8).toString('hex')}`;
  return {
    ok: true,
    gatewayRef,
    brand,
    last4,
    amount,
    currency,
    idempotencyKey,
    simulatePostChargeFailure: simulationMode === 'crash_after_charge',
  };
}

export async function refundPayment({ gatewayRef, amount, reason }) {
  await sleep(150);
  const refundRef = `re_${crypto.randomBytes(8).toString('hex')}`;
  return {
    ok: true,
    refundRef,
    gatewayRef,
    amount,
    reason,
    refundedAt: new Date().toISOString(),
  };
}
