import React from 'react';
import { Ticket, Calendar, MapPin, ShieldCheck, Printer } from 'lucide-react';

function DeterministicBarcode({ code }) {
  const bars = [];
  let seed = 0;
  for (let i = 0; i < code.length; i++) {
    seed = (seed * 31 + code.charCodeAt(i)) >>> 0;
  }
  let x = 2;
  for (let i = 0; i < 42; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const w = (seed % 3) + 1;
    if (i % 2 === 0 || seed % 5 === 0) {
      bars.push(<rect key={i} x={x} y={0} width={w} height={34} fill="#111827" />);
    }
    x += w + 2;
  }
  return (
    <div className="barcode-box">
      <svg width="100%" height="34" viewBox={`0 0 ${Math.max(140, x)} 34`} preserveAspectRatio="none">
        {bars}
      </svg>
      <span>{code}</span>
    </div>
  );
}

export function MyTicketsView({ orders, ledger, loading, user, onOpenAuth, onBrowseShows }) {
  if (!user) {
    return (
      <div className="container">
        <div className="panel-card empty-state-compact" style={{ padding: 50 }}>
          <Ticket size={34} color="#8b5cf6" style={{ marginBottom: 10 }} />
          <h2 style={{ marginBottom: 6 }}>Sign in to view your tickets</h2>
          <p style={{ marginBottom: 18 }}>
            Your confirmed tickets, unique seat codes, and payment ledger live here.
          </p>
          <button className="btn btn-primary" onClick={onOpenAuth}>
            Continue as Guest / Sign In
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="section-heading">
        <div>
          <h2>My Tickets & Order History</h2>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            Signed in as {user.name} ({user.email})
          </span>
        </div>
        <button className="btn btn-secondary btn-sm" onClick={() => window.print()}>
          <Printer size={14} />
          Print Passes
        </button>
      </div>

      {loading ? (
        <div className="panel-card empty-state-compact">Loading orders...</div>
      ) : orders.length === 0 ? (
        <div className="panel-card empty-state-compact" style={{ padding: 48, marginBottom: 24 }}>
          <Ticket size={34} color="#98a2bd" style={{ marginBottom: 10 }} />
          <h3 style={{ marginBottom: 6 }}>No tickets booked yet</h3>
          <p style={{ marginBottom: 16 }}>Pick seats for a live show to see your digital passes here.</p>
          <button className="btn btn-primary btn-sm" onClick={onBrowseShows}>
            Browse Concerts
          </button>
        </div>
      ) : (
        <div className="tickets-grid" style={{ marginBottom: 28 }}>
          {orders.map((order) => (
            <div key={order.id} className="order-card">
              <div className="order-top">
                <div className="order-title">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                    <h3>{order.show?.title || 'Concert Ticket Order'}</h3>
                    <span className={`status-pill st-${order.status}`}>{order.status}</span>
                  </div>
                  <p>
                    <Calendar size={12} style={{ verticalAlign: -2 }} />{' '}
                    {order.show?.eventDate
                      ? new Date(order.show.eventDate).toLocaleDateString('en-US', {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })
                      : ''}{' '}
                    · <MapPin size={12} style={{ verticalAlign: -2 }} /> {order.show?.venue},{' '}
                    {order.show?.city}
                  </p>
                </div>

                <div style={{ textAlign: 'right' }}>
                  <div className="mono" style={{ fontSize: 13, fontWeight: 700 }}>
                    {order.orderNumber}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    ${order.totalAmount.toFixed(2)} · {order.cardBrand} •••• {order.cardLast4}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-dim)' }} className="mono">
                    Ref: {order.paymentGatewayRef}
                  </div>
                </div>
              </div>

              <div className="ticket-passes">
                {(order.tickets || []).map((t) => (
                  <div key={t.id} className="ticket-pass">
                    <div className="ticket-pass-top">
                      <div>
                        <span style={{ fontSize: 10.5, color: '#c4b5fd', fontWeight: 700, textTransform: 'uppercase' }}>
                          {t.sectionName}
                        </span>
                        <div className="ticket-seat">{t.seatId}</div>
                      </div>
                      <div className="ticket-price">${t.price}</div>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      Row <strong style={{ color: '#fff' }}>{t.row}</strong> · Seat{' '}
                      <strong style={{ color: '#fff' }}>{t.number}</strong> · Tier{' '}
                      <strong style={{ color: '#fff' }}>{t.tier}</strong>
                    </div>
                    <DeterministicBarcode code={t.ticketCode} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {ledger.length > 0 && (
        <div className="panel-card">
          <div className="panel-header">
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={16} color="#10b981" />
              Payment Audit Ledger (Idempotency & Refund Safety)
            </h3>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {ledger.length} recent attempt(s)
            </span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Amount</th>
                  <th>Card</th>
                  <th>Mode</th>
                  <th>Gateway / Refund Ref</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <span className={`status-pill st-${entry.status}`}>{entry.status}</span>
                    </td>
                    <td className="mono">${entry.amount.toFixed(2)}</td>
                    <td className="mono">
                      {entry.cardBrand} •••• {entry.cardLast4}
                    </td>
                    <td className="mono">{entry.simulationMode}</td>
                    <td className="mono" style={{ fontSize: 11.5 }}>
                      {entry.gatewayRef || '—'}
                      {entry.refundRef ? ` / ${entry.refundRef}` : ''}
                    </td>
                    <td style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                      {entry.reason || 'Confirmed & tickets issued'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
