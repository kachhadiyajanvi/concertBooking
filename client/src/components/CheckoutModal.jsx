import React, { useMemo, useState } from 'react';
import { X, Lock, AlertCircle, CheckCircle2, ShieldCheck, RefreshCw } from 'lucide-react';
import { api } from '../lib/api.js';

function makeIdempotencyKey() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `pay_${crypto.randomUUID()}`;
  }
  return `pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function formatCardNumber(val) {
  const digits = val.replace(/\D/g, '').slice(0, 16);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function CheckoutModal({
  hold,
  show,
  user,
  token,
  onClose,
  onSuccess,
  onHoldLost,
}) {
  const [holderName, setHolderName] = useState(user?.name || '');
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [expiry, setExpiry] = useState('09/29');
  const [cvc, setCvc] = useState('424');
  const [simulationMode, setSimulationMode] = useState('approve');
  const [idempotencyKey, setIdempotencyKey] = useState(() => makeIdempotencyKey());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');

  const modeHint = useMemo(() => {
    switch (simulationMode) {
      case 'decline':
        return 'Simulates issuer decline (402). $0 charged — your hold stays active so you can retry.';
      case 'slow':
        return 'Delays gateway by 3.5s while Phase-1 grace lock prevents expiry sweeper from releasing your seats.';
      case 'crash_after_charge':
        return 'Simulates crash after gateway charge to demonstrate automatic compensating refund & seat release.';
      default:
        return 'Standard approval flow: lock hold → charge gateway → atomically mark sold & issue unique tickets.';
    }
  }, [simulationMode]);

  async function handlePay(e) {
    e.preventDefault();
    setError('');
    setErrorCode('');
    setLoading(true);
    try {
      const res = await api.payHold(
        hold.id,
        {
          card: { holderName, number: cardNumber, expiry, cvc },
          simulationMode,
        },
        token,
        idempotencyKey
      );
      onSuccess(res);
    } catch (err) {
      setError(err.message);
      setErrorCode(err.code || '');
      // On decline, rotate idempotency key so a subsequent corrected attempt runs cleanly
      if (err.code === 'PAYMENT_DECLINED') {
        if (err.details?.holdExpired) {
          onHoldLost?.(err.message);
        } else {
          setIdempotencyKey(makeIdempotencyKey());
        }
      } else if (
        err.code === 'HOLD_EXPIRED' ||
        err.code === 'HOLD_RELEASED' ||
        err.code === 'PAYMENT_AUTO_REFUNDED'
      ) {
        onHoldLost?.(err.message);
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={loading ? undefined : onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Secure Checkout</h2>
            <p>
              {show?.title} · {hold.seatIds.join(', ')}
            </p>
          </div>
          <button className="icon-btn" onClick={onClose} disabled={loading} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="price-breakdown" style={{ marginTop: 0, borderTop: 'none', paddingTop: 0 }}>
          <div className="price-row">
            <span>{hold.seatIds.length} Seat(s) subtotal</span>
            <span>${hold.subtotal.toFixed(2)}</span>
          </div>
          <div className="price-row">
            <span>Service fee</span>
            <span>${hold.serviceFee.toFixed(2)}</span>
          </div>
          <div className="price-row total">
            <span>Total Charge</span>
            <span>${hold.totalAmount.toFixed(2)}</span>
          </div>
        </div>

        {error && (
          <div className={`alert ${errorCode === 'PAYMENT_AUTO_REFUNDED' ? 'alert-warn' : 'alert-error'}`}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        <form className="form-grid" onSubmit={handlePay}>
          <div className="field">
            <label>Cardholder Name</label>
            <input
              type="text"
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              required
              disabled={loading}
            />
          </div>

          <div className="field">
            <label>Card Number</label>
            <input
              type="text"
              className="mono"
              value={cardNumber}
              onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
              placeholder="4242 4242 4242 4242"
              required
              disabled={loading}
            />
          </div>

          <div className="form-row-2">
            <div className="field">
              <label>Expiry</label>
              <input
                type="text"
                className="mono"
                value={expiry}
                onChange={(e) => setExpiry(e.target.value.slice(0, 5))}
                placeholder="MM/YY"
                required
                disabled={loading}
              />
            </div>
            <div className="field">
              <label>CVC</label>
              <input
                type="text"
                className="mono"
                value={cvc}
                onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="424"
                required
                disabled={loading}
              />
            </div>
          </div>

          <div className="mode-selector">
            <div className="field">
              <label style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <ShieldCheck size={13} color="#8b5cf6" />
                Payment Simulator Mode (Safety Verification)
              </label>
              <select
                value={simulationMode}
                onChange={(e) => setSimulationMode(e.target.value)}
                disabled={loading}
              >
                <option value="approve">Approve Normally (Success)</option>
                <option value="decline">Simulate Card Decline (Hold Retained)</option>
                <option value="slow">Simulate Slow Gateway (3.5s Grace Lock)</option>
                <option value="crash_after_charge">Simulate Crash After Charge (Auto-Refund)</option>
              </select>
            </div>
            <small>{modeHint}</small>
          </div>

          <div className="idem-badge">
            <span>Idempotency-Key: {idempotencyKey.slice(0, 22)}...</span>
            <button
              type="button"
              className="remove-btn"
              onClick={() => setIdempotencyKey(makeIdempotencyKey())}
              title="Rotate idempotency key"
              disabled={loading}
            >
              <RefreshCw size={12} />
            </button>
          </div>

          <button type="submit" className="btn btn-amber btn-full" disabled={loading}>
            {loading ? (
              <>
                <RefreshCw size={15} />
                Confirming & Locking Seats...
              </>
            ) : (
              <>
                <Lock size={15} />
                Pay ${hold.totalAmount.toFixed(2)} Now
              </>
            )}
          </button>

          <div className="safety-note" style={{ justifyContent: 'center' }}>
            <CheckCircle2 size={13} color="#10b981" />
            <span>Demo sandbox payment — no real card is charged.</span>
          </div>
        </form>
      </div>
    </div>
  );
}
