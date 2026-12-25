import React from 'react';
import { Calendar, MapPin, ShieldCheck, Timer, Zap, ArrowRight } from 'lucide-react';

function formatEventDate(iso) {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export function ShowList({ shows, loading, onSelectShow, onOpenLab }) {
  return (
    <div className="container">
      <section className="hero">
        <div>
          <div className="hero-eyebrow">
            <Zap size={13} />
            MERN + MongoDB ACID Transactions + Socket.IO
          </div>
          <h1>Every seat sold once. Zero double-bookings.</h1>
          <p>
            Pick live concert seats with instant multi-user sync, time-limited holds that
            automatically return unpaid seats back on sale, and idempotent payment protection so
            nobody ever pays for a seat they don&apos;t get.
          </p>
          <div style={{ display: 'flex', gap: 10, marginTop: 20, flexWrap: 'wrap' }}>
            {shows[0] && (
              <button className="btn btn-primary" onClick={() => onSelectShow(shows[0])}>
                Pick Seats Now
                <ArrowRight size={15} />
              </button>
            )}
            <button className="btn btn-secondary" onClick={onOpenLab}>
              <Zap size={14} />
              Run 50-Buyer Stress Test
            </button>
          </div>
        </div>

        <div className="hero-guarantees">
          <div className="guarantee-card">
            <div className="guarantee-icon">
              <ShieldCheck size={17} />
            </div>
            <div>
              <strong>At Most One Owner Per Seat</strong>
              <span>
                Atomic MongoDB transactions + unique index on <code>(showId, seatId)</code> in the
                Ticket ledger.
              </span>
            </div>
          </div>
          <div className="guarantee-card">
            <div className="guarantee-icon" style={{ background: 'rgba(245,158,11,0.16)', color: '#fbbf24' }}>
              <Timer size={17} />
            </div>
            <div>
              <strong>Automatic Hold Expiry</strong>
              <span>
                Lazy read/write checks plus an active background sweeper immediately put unpaid
                seats back on sale.
              </span>
            </div>
          </div>
          <div className="guarantee-card">
            <div className="guarantee-icon" style={{ background: 'rgba(16,185,129,0.16)', color: '#6ee7b7' }}>
              <Zap size={17} />
            </div>
            <div>
              <strong>Never Charged Without a Seat</strong>
              <span>
                3-phase lock-before-charge checkout, idempotency keys, and automatic compensating
                refunds on failure.
              </span>
            </div>
          </div>
        </div>
      </section>

      <div className="section-heading">
        <h2>Upcoming Shows On Sale</h2>
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          {shows.length} arena events live
        </span>
      </div>

      {loading ? (
        <div className="panel-card empty-state-compact">Loading live concerts and seat counts...</div>
      ) : (
        <div className="shows-grid">
          {shows.map((show) => {
            const total = Math.max(1, show.counts?.total || show.totalSeats || 1);
            const soldPct = ((show.counts?.sold || 0) / total) * 100;
            const heldPct = ((show.counts?.held || 0) / total) * 100;
            const freePct = ((show.counts?.available || 0) / total) * 100;

            return (
              <article key={show.id} className="show-card">
                <div
                  className="show-banner"
                  style={{
                    background: `linear-gradient(135deg, ${show.accent}cc, ${show.accentSecondary}aa)`,
                  }}
                >
                  <span className="show-badge">{show.badge}</span>
                  <div>
                    <div className="show-artist">{show.artist}</div>
                    <h3 className="show-title">{show.title}</h3>
                  </div>
                </div>

                <div className="show-body">
                  <div className="show-meta">
                    <div className="show-meta-row">
                      <Calendar size={14} />
                      <span>
                        {formatEventDate(show.eventDate)} · Doors {show.doorsOpen}
                      </span>
                    </div>
                    <div className="show-meta-row">
                      <MapPin size={14} />
                      <span>
                        {show.venue}, {show.city}
                      </span>
                    </div>
                  </div>

                  <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{show.description}</p>

                  <div className="availability-bar">
                    <div className="bar-track" aria-label="Seat availability">
                      <div className="bar-sold" style={{ width: `${soldPct}%` }} />
                      <div className="bar-held" style={{ width: `${heldPct}%` }} />
                      <div className="bar-free" style={{ width: `${freePct}%` }} />
                    </div>
                    <div className="bar-legend">
                      <span>{show.counts?.available ?? 0} free</span>
                      <span>{show.counts?.held ?? 0} held</span>
                      <span>{show.counts?.sold ?? 0} sold</span>
                    </div>
                  </div>

                  <div className="show-footer">
                    <div className="price-from">
                      <small>Tickets from</small>
                      <strong>${show.minPrice}</strong>
                    </div>
                    <button className="btn btn-primary btn-sm" onClick={() => onSelectShow(show)}>
                      Select Seats
                      <ArrowRight size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
