import React, { useEffect, useState } from 'react';
import { Zap, ShieldCheck, CheckCircle2, XCircle, RefreshCw, Play } from 'lucide-react';
import { api } from '../lib/api.js';

const DESIGN_NOTE_BULLETS = [
  {
    title: 'Virtual Waiting Room & Edge Admission Control',
    body: 'Front the sale with CDN + edge rate limiting and a FIFO virtual waiting room (Redis sorted set / queue tokens). Only admit a controlled wave (e.g., 5,000–10,000 active buyers) into the booking service at a time so 500,000 arriving users never stampede the primary database simultaneously.',
  },
  {
    title: 'Fast Cached Seat Map Reads (CDN + Redis)',
    body: 'Serve the 50,000-seat static arena layout from a CDN and store live seat status bitmaps/hashes per section in Redis. Push incremental diffs over WebSockets/SSE (sharded by show/section) so 95%+ of read traffic never touches MongoDB.',
  },
  {
    title: 'Sharded Atomic Seat Locking & Single Source of Truth',
    body: 'Shard seat inventory by (showId, sectionId) and route each hold through atomic conditional writes (Redis Lua lease + MongoDB ACID transaction). Enforce a hard unique compound index on Ticket(showId, seatId) so double-selling is physically impossible even under application bugs or network retries.',
  },
  {
    title: 'Self-Expiring Holds Without Relying on Slow TTL Monitors',
    body: 'Use Redis key expiration events + a distributed worker pool sweeping expired holds every 1–2 seconds, backed by lazy read/write expiration checks (holdExpiresAt <= now) so unpaid seats instantly become claimable the exact millisecond their timer ends.',
  },
  {
    title: '3-Phase Idempotent Checkout & Compensating Refunds',
    body: 'Require client Idempotency-Keys on payment. Phase 1 atomically locks the hold into "confirming" with a 30s grace lease (rejecting expired holds before charging). Phase 2 calls the payment provider outside DB locks. Phase 3 finalizes seats -> "sold" or immediately triggers an automatic refund if finalization fails — guaranteeing nobody pays for a seat they do not get.',
  },
  {
    title: 'Observability, Backpressure & Graceful Degradation',
    body: 'Track hold conflict ratio, p99 lock latency, sweeper lag, and payment-to-ticket reconciliation alerts continuously. Use stateless auto-scaled Node.js pods behind a load balancer, circuit breakers on payment gateways, and automated reconciliation jobs verifying paid orders === issued tickets.',
  },
];

export function ConcurrencyLab({ shows, onAfterStressTest }) {
  const [selectedShowId, setSelectedShowId] = useState(shows[0]?.id || '');
  const [concurrency, setConcurrency] = useState(50);
  const [completePayment, setCompletePayment] = useState(true);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [integrity, setIntegrity] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);

  useEffect(() => {
    if (!selectedShowId && shows[0]?.id) {
      setSelectedShowId(shows[0].id);
    }
  }, [shows, selectedShowId]);

  async function refreshIntegrity(showId = selectedShowId) {
    setAuditLoading(true);
    try {
      const report = await api.getIntegrity(showId);
      setIntegrity(report);
    } catch (err) {
      setError(err.message);
    } finally {
      setAuditLoading(false);
    }
  }

  useEffect(() => {
    if (selectedShowId) {
      refreshIntegrity(selectedShowId);
    }
  }, [selectedShowId]);

  async function handleRun() {
    if (!selectedShowId) return;
    setRunning(true);
    setError('');
    try {
      const data = await api.runStressTest({
        showId: selectedShowId,
        concurrency: Number(concurrency),
        completeWinnerPayment: completePayment,
        releaseIfUnpaid: !completePayment,
      });
      setResult(data);
      setIntegrity(data.integrity);
      onAfterStressTest?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="container">
      <div className="section-heading">
        <div>
          <h2>Concurrency Stress Test Lab & Architecture</h2>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Fire dozens of simultaneous requests at the exact same MongoDB seat and verify every
            safety invariant live.
          </span>
        </div>
      </div>

      <div className="lab-grid">
        <div className="panel-card">
          <div className="panel-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Zap size={16} color="#f59e0b" />
              Single-Seat Stampede Simulator
            </h3>
          </div>

          <div className="form-grid" style={{ marginBottom: 14 }}>
            <div className="field">
              <label>Target Concert Show</label>
              <select
                value={selectedShowId}
                onChange={(e) => setSelectedShowId(e.target.value)}
                disabled={running}
              >
                {shows.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.counts?.available ?? 0} free)
                  </option>
                ))}
              </select>
            </div>

            <div className="form-row-2">
              <div className="field">
                <label>Simultaneous Buyers</label>
                <select
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  disabled={running}
                >
                  {[10, 25, 50, 75, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} concurrent requests
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>After Winner Locks Seat</label>
                <select
                  value={completePayment ? 'pay' : 'release'}
                  onChange={(e) => setCompletePayment(e.target.value === 'pay')}
                  disabled={running}
                >
                  <option value="pay">Complete Payment (Sell Seat)</option>
                  <option value="release">Release Hold (Keep Seat Free)</option>
                </select>
              </div>
            </div>

            <button className="btn btn-amber btn-full" onClick={handleRun} disabled={running || !selectedShowId}>
              <Play size={15} />
              {running
                ? `Firing ${concurrency} Simultaneous Requests...`
                : `Launch ${concurrency}-Buyer Race on One Seat`}
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {result && (
            <div>
              <div className={`alert ${result.doubleHoldPrevented ? 'alert-success' : 'alert-error'}`}>
                {result.doubleHoldPrevented ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                <span>
                  Target seat <strong className="mono">{result.seatId}</strong>: exactly{' '}
                  <strong>{result.winners}</strong> winner ({result.winnerName}) and{' '}
                  <strong>{result.conflicts409}</strong> clean 409 conflicts in{' '}
                  <strong>{result.holdPhaseMs}ms</strong>.
                  {result.paymentOutcome?.action === 'paid' && (
                    <>
                      {' '}
                      Ticket issued: <strong className="mono">{result.paymentOutcome.ticketCode}</strong>.
                    </>
                  )}
                </span>
              </div>

              <div className="metrics-grid">
                <div className="metric-box">
                  <small>Winners</small>
                  <strong style={{ color: '#6ee7b7' }}>{result.winners}</strong>
                </div>
                <div className="metric-box">
                  <small>409 Conflicts</small>
                  <strong style={{ color: '#fbbf24' }}>{result.conflicts409}</strong>
                </div>
                <div className="metric-box">
                  <small>p95 Latency</small>
                  <strong>{result.latency.p95}ms</strong>
                </div>
                <div className="metric-box">
                  <small>Other Errors</small>
                  <strong style={{ color: result.otherErrors === 0 ? '#6ee7b7' : '#f87171' }}>
                    {result.otherErrors}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="panel-card">
          <div className="panel-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="#10b981" />
              Live MongoDB Invariant Audit
            </h3>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => refreshIntegrity()}
              disabled={auditLoading}
            >
              <RefreshCw size={13} />
              Re-verify
            </button>
          </div>

          {integrity ? (
            <>
              <div className={`alert ${integrity.allPassed ? 'alert-success' : 'alert-error'}`}>
                {integrity.allPassed ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                <span>
                  {integrity.allPassed
                    ? 'All database safety invariants verified cleanly.'
                    : 'Invariant mismatch detected — inspect checks below.'}
                </span>
              </div>

              <div className="check-list">
                {integrity.checks.map((c) => (
                  <div key={c.name} className="check-row">
                    <div>
                      <strong>{c.name}</strong>
                      <span>{c.description}</span>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <span className={`status-pill ${c.ok ? 'st-ok' : 'st-fail'}`}>
                        {c.ok ? 'PASS' : 'FAIL'}
                      </span>
                      <div className="mono" style={{ fontSize: 10.5, color: 'var(--text-dim)', marginTop: 3 }}>
                        {c.actual} / {c.expected}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="empty-state-compact">Running integrity audit...</div>
          )}
        </div>
      </div>

      <div className="panel-card">
        <div className="panel-header" style={{ marginBottom: 4 }}>
          <h3>Design Note: 50,000 Seats &amp; 500,000 People in the First 10 Minutes</h3>
          <span className="status-pill st-ok">6-Point Architecture</span>
        </div>
        <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          The exact architecture documented in <code>README.md</code> for scaling this MERN booking
          core to massive stadium on-sales.
        </p>

        <div className="design-list">
          {DESIGN_NOTE_BULLETS.map((item, idx) => (
            <div key={item.title} className="design-card">
              <div className="design-num">{idx + 1}</div>
              <h4>{item.title}</h4>
              <p>{item.body}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
