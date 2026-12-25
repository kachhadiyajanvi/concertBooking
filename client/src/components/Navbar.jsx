import React from 'react';
import { Ticket, Music, ShieldCheck, User, LogOut, Zap } from 'lucide-react';

export function Navbar({
  activeView,
  onNavigate,
  user,
  onOpenAuth,
  onLogout,
  socketConnected,
  activeHoldCount,
  orderCount,
}) {
  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <button className="brand" onClick={() => onNavigate('shows')}>
          <div className="brand-mark">
            <Ticket size={19} color="#fff" />
          </div>
          <div>
            <span className="brand-title">StagePass</span>
            <span className="brand-sub">Live Concert Ticketing</span>
          </div>
        </button>

        <nav className="nav-links" aria-label="Main navigation">
          <button
            className={`nav-tab ${activeView === 'shows' || activeView === 'booking' ? 'active' : ''}`}
            onClick={() => onNavigate('shows')}
          >
            <Music size={15} />
            Concerts
            {activeHoldCount > 0 && <span className="nav-badge">{activeHoldCount}</span>}
          </button>
          <button
            className={`nav-tab ${activeView === 'tickets' ? 'active' : ''}`}
            onClick={() => onNavigate('tickets')}
          >
            <Ticket size={15} />
            My Tickets
            {orderCount > 0 && <span className="nav-badge">{orderCount}</span>}
          </button>
          <button
            className={`nav-tab ${activeView === 'lab' ? 'active' : ''}`}
            onClick={() => onNavigate('lab')}
          >
            <Zap size={15} />
            Concurrency Lab
          </button>
        </nav>

        <div className="nav-right">
          <div className="live-pill" title={socketConnected ? 'Real-time seat sync connected' : 'Reconnecting...'}>
            <span className="live-dot" style={{ background: socketConnected ? '#10b981' : '#f59e0b' }} />
            {socketConnected ? 'Live' : 'Syncing'}
          </div>

          {user ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button className="user-pill" onClick={onOpenAuth} title="Account / switch buyer">
                <span className="user-avatar">{user.name?.charAt(0)?.toUpperCase() || 'G'}</span>
                <span>{user.name}</span>
              </button>
              <button className="icon-btn" onClick={onLogout} title="Sign out">
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <button className="btn btn-secondary btn-sm" onClick={onOpenAuth}>
              <User size={14} />
              Sign In
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
