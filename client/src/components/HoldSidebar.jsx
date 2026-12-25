import React, { useEffect, useState } from 'react';
import { Clock, Lock, ShieldCheck, Trash2, X, CreditCard } from 'lucide-react';

function formatCountdown(msRemaining) {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function HoldSidebar({
  show,
  selectedSeats,
  activeHold,
  serverOffsetMs,
  onRemoveSeat,
  onHoldSeats,
  onReleaseHold,
  onProceedToCheckout,
  onHoldExpiredLocal,
  holdingLoading,
  releasingLoading,
}) {
  const [nowMs, setNowMs] = useState(Date.now() + serverOffsetMs);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now() + serverOffsetMs);
    }, 250);
    return () => clearInterval(id);
  }, [serverOffsetMs]);

  const expiresAtMs = activeHold?.expiresAt ? new Date(activeHold.expiresAt).getTime() : 0;
  const remainingMs = activeHold ? Math.max(0, expiresAtMs - nowMs) : 0;

  useEffect(() => {
    if (activeHold && activeHold.status === 'active' && remainingMs === 0) {
      onHoldExpiredLocal?.();
    }
  }, [activeHold, remainingMs, onHoldExpiredLocal]);

  const feeRate = show?.convenienceFeeRate ?? 0.06;
  const subtotal = activeHold
    ? activeHold.subtotal
    : Math.round(selectedSeats.reduce((sum, s) => sum + s.price, 0) * 100) / 100;
  const serviceFee = activeHold
    ? activeHold.serviceFee
    : Math.round(subtotal * feeRate * 100) / 100;
  const total = activeHold ? activeHold.totalAmount : Math.round((subtotal + serviceFee) * 100) / 100;

  const isUrgent = activeHold && remainingMs < 45000;

  return (
    <aside className="sidebar">
      <div className="panel-card">
        <div className="panel-header">
          <h3>{activeHold ? 'Your Active Hold' : 'Selected Seats'}</h3>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {activeHold ? `${activeHold.seatIds.length} locked` : `${selectedSeats.length}/${show?.maxSeatsPerHold || 6}`}
          </span>
        </div>

        {activeHold ? (
          <>
            <div className={`timer-box ${isUrgent ? 'urgent' : ''}`}>
              <div>
                <div className="timer-label" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={13} />
                  {activeHold.status === 'confirming' ? 'Payment locked' : 'Seats held for'}
                </div>
                <small style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Unpaid seats return on sale at 00:00
                </small>
              </div>
              <div className="timer-clock">{formatCountdown(remainingMs)}</div>
            </div>

            <div className="selected-list">
              {activeHold.seats.map((seat) => (
                <div key={seat.seatId} className="selected-item">
                  <div className="selected-item-meta">
                    <strong>{seat.seatId}</strong>
                    <span>
                      {seat.sectionName} · Row {seat.row} Seat {seat.number}
                    </span>
                  </div>
                  <div className="selected-item-right">${seat.price}</div>
                </div>
              ))}
            </div>

            <div className="price-breakdown">
              <div className="price-row">
                <span>Tickets subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div className="price-row">
                <span>Service fee ({Math.round(feeRate * 100)}%)</span>
                <span>${serviceFee.toFixed(2)}</span>
              </div>
              <div className="price-row total">
                <span>Total Due</span>
                <span>${total.toFixed(2)}</span>
              </div>
            </div>

            <div style={{ display: 'grid', gap: 8 }}>
              <button
                className="btn btn-amber btn-full"
                onClick={onProceedToCheckout}
                disabled={remainingMs === 0}
              >
                <CreditCard size={15} />
                Pay & Confirm Tickets
              </button>
              <button
                className="btn btn-danger btn-full btn-sm"
                onClick={onReleaseHold}
                disabled={releasingLoading || activeHold.status === 'confirming'}
              >
                <Trash2 size={14} />
                {releasingLoading ? 'Releasing...' : 'Release Hold Early'}
              </button>
            </div>
          </>
        ) : selectedSeats.length === 0 ? (
          <div className="empty-state-compact">
            Click any available seat on the map or use <strong>Best Available</strong> to reserve
            adjacent seats together.
          </div>
        ) : (
          <>
            <div className="selected-list">
              {selectedSeats.map((seat) => (
                <div key={seat.seatId} className="selected-item">
                  <div className="selected-item-meta">
                    <strong>{seat.seatId}</strong>
                    <span>
                      {seat.sectionName} · Row {seat.row} Seat {seat.number}
                    </span>
                  </div>
                  <div className="selected-item-right">
                    <span>${seat.price}</span>
                    <button
                      className="remove-btn"
                      onClick={() => onRemoveSeat(seat.seatId)}
                      aria-label={`Remove ${seat.seatId}`}
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <div className="price-breakdown">
              <div className="price-row">
                <span>Tickets subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div className="price-row">
                <span>Service fee ({Math.round(feeRate * 100)}%)</span>
                <span>${serviceFee.toFixed(2)}</span>
              </div>
              <div className="price-row total">
                <span>Estimated Total</span>
                <span>${total.toFixed(2)}</span>
              </div>
            </div>

            <button
              className="btn btn-primary btn-full"
              onClick={onHoldSeats}
              disabled={holdingLoading}
            >
              <Lock size={15} />
              {holdingLoading
                ? 'Locking Seats Atomically...'
                : `Hold ${selectedSeats.length} Seat${selectedSeats.length > 1 ? 's' : ''} (${Math.round(
                    (show?.holdDurationSeconds || 180) / 60
                  )} min)`}
            </button>
          </>
        )}
      </div>

      <div className="panel-card" style={{ padding: 15 }}>
        <div className="safety-note">
          <ShieldCheck size={16} color="#10b981" style={{ flexShrink: 0, marginTop: 1 }} />
          <span>
            Holding seats runs inside an all-or-nothing MongoDB ACID transaction. If someone else
            claims a seat a millisecond earlier, zero partial seats are locked.
          </span>
        </div>
      </div>
    </aside>
  );
}
