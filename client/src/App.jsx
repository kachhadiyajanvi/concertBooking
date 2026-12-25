import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2, Ticket, Users, Clock } from 'lucide-react';
import { api } from './lib/api.js';
import { getSocket } from './lib/socket.js';
import { clearStoredAuth, loadStoredAuth, saveStoredAuth } from './lib/auth.js';
import { Navbar } from './components/Navbar.jsx';
import { ShowList } from './components/ShowList.jsx';
import { SeatMap } from './components/SeatMap.jsx';
import { HoldSidebar } from './components/HoldSidebar.jsx';
import { CheckoutModal } from './components/CheckoutModal.jsx';
import { AuthModal } from './components/AuthModal.jsx';
import { MyTicketsView } from './components/MyTicketsView.jsx';
import { ConcurrencyLab } from './components/ConcurrencyLab.jsx';
import { ToastStack } from './components/Toast.jsx';

export default function App() {
  const [auth, setAuth] = useState(() => loadStoredAuth());
  const [activeView, setActiveView] = useState('shows'); // shows | booking | tickets | lab
  const [shows, setShows] = useState([]);
  const [showsLoading, setShowsLoading] = useState(true);

  const [selectedShow, setSelectedShow] = useState(null);
  const [seats, setSeats] = useState([]);
  const [counts, setCounts] = useState({ total: 0, available: 0, held: 0, sold: 0 });
  const [seatMapLoading, setSeatMapLoading] = useState(false);

  const [selectedSeatIds, setSelectedSeatIds] = useState([]);
  const [activeHold, setActiveHold] = useState(null);
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [recentUpdatedIds, setRecentUpdatedIds] = useState(() => new Set());

  const [holdingLoading, setHoldingLoading] = useState(false);
  const [releasingLoading, setReleasingLoading] = useState(false);
  const [bestLoading, setBestLoading] = useState(false);

  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const [showCheckoutModal, setShowCheckoutModal] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState(null);

  const [orders, setOrders] = useState([]);
  const [ledger, setLedger] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [activeHoldCount, setActiveHoldCount] = useState(0);

  const [socketConnected, setSocketConnected] = useState(false);
  const [toasts, setToasts] = useState([]);
  const flashTimers = useRef(new Map());

  const addToast = useCallback((message, type = 'success') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-4), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncServerTime = useCallback((serverTimeIso) => {
    if (!serverTimeIso) return;
    const serverMs = new Date(serverTimeIso).getTime();
    if (!Number.isNaN(serverMs)) {
      setServerOffsetMs(serverMs - Date.now());
    }
  }, []);

  const loadShows = useCallback(async () => {
    setShowsLoading(true);
    try {
      const data = await api.listShows();
      setShows(data.shows || []);
      syncServerTime(data.serverTime);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setShowsLoading(false);
    }
  }, [addToast, syncServerTime]);

  const loadOrders = useCallback(
    async (tok = auth?.token) => {
      if (!tok) {
        setOrders([]);
        setLedger([]);
        setActiveHoldCount(0);
        return;
      }
      setOrdersLoading(true);
      try {
        const [ordData, holdData] = await Promise.all([api.myOrders(tok), api.myHolds(tok)]);
        setOrders(ordData.orders || []);
        setLedger(ordData.ledger || []);
        setActiveHoldCount((holdData.holds || []).length);
      } catch (err) {
        if (err.status === 401) {
          clearStoredAuth();
          setAuth(null);
        }
      } finally {
        setOrdersLoading(false);
      }
    },
    [auth?.token]
  );

  const loadSeatMap = useCallback(
    async (showId, tok = auth?.token) => {
      if (!showId) return;
      setSeatMapLoading(true);
      try {
        const data = await api.getSeatMap(showId, tok);
        setSelectedShow(data.show);
        setSeats(data.seats || []);
        setCounts(data.counts || { total: 0, available: 0, held: 0, sold: 0 });
        setActiveHold(data.activeHold || null);
        if (data.activeHold) {
          setSelectedSeatIds([]);
        }
        syncServerTime(data.serverTime);
      } catch (err) {
        addToast(err.message, 'error');
      } finally {
        setSeatMapLoading(false);
      }
    },
    [auth?.token, addToast, syncServerTime]
  );

  useEffect(() => {
    loadShows();
  }, [loadShows]);

  useEffect(() => {
    if (auth?.token) {
      loadOrders(auth.token);
    }
  }, [auth?.token, loadOrders]);

  // Socket.IO live seat sync
  useEffect(() => {
    const socket = getSocket();

    const onConnect = () => setSocketConnected(true);
    const onDisconnect = () => setSocketConnected(false);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    setSocketConnected(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  useEffect(() => {
    if (!selectedShow?.id) return;
    const socket = getSocket();
    const roomId = selectedShow.id;
    socket.emit('show:join', roomId);

    const handleSeatsUpdated = (payload) => {
      if (payload.showId !== roomId) return;
      syncServerTime(payload.serverTime);

      const updates = new Map((payload.seats || []).map((s) => [s.seatId, s]));
      if (updates.size === 0) return;

      const updatedIdList = Array.from(updates.keys());

      setSeats((prev) => {
        let available = 0;
        let held = 0;
        let sold = 0;
        const next = prev.map((seat) => {
          const patch = updates.get(seat.seatId);
          let row = seat;
          if (patch) {
            row = {
              ...seat,
              status: patch.status,
              holdExpiresAt: patch.holdExpiresAt ?? null,
              heldByMe:
                patch.status === 'held' && !!auth?.user?.userId && patch.heldBy === auth.user.userId,
            };
          }
          if (row.status === 'available') available++;
          else if (row.status === 'held') held++;
          else sold++;
          return row;
        });
        setCounts({ total: next.length, available, held, sold });
        return next;
      });

      // Drop seats from local unheld selection if someone else just grabbed or bought them
      setSelectedSeatIds((prev) => {
        const lost = prev.filter((id) => {
          const u = updates.get(id);
          return u && u.status !== 'available' && u.heldBy !== auth?.user?.userId;
        });
        if (lost.length > 0) {
          addToast(
            `Seat${lost.length > 1 ? 's' : ''} ${lost.join(', ')} just became unavailable.`,
            'warn'
          );
          return prev.filter((id) => !lost.includes(id));
        }
        return prev;
      });

      // Subtle pulse highlight on updated seats
      setRecentUpdatedIds((prev) => {
        const next = new Set(prev);
        for (const id of updatedIdList) next.add(id);
        return next;
      });
      for (const id of updatedIdList) {
        clearTimeout(flashTimers.current.get(id));
        flashTimers.current.set(
          id,
          setTimeout(() => {
            setRecentUpdatedIds((prev) => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          }, 950)
        );
      }
    };

    socket.on('seats:updated', handleSeatsUpdated);
    return () => {
      socket.emit('show:leave', roomId);
      socket.off('seats:updated', handleSeatsUpdated);
    };
  }, [selectedShow?.id, auth?.user?.userId, syncServerTime, addToast]);

  const selectedSeats = useMemo(() => {
    const set = new Set(selectedSeatIds);
    return seats.filter((s) => set.has(s.seatId));
  }, [seats, selectedSeatIds]);

  const handleSelectShow = async (show) => {
    setSelectedShow(show);
    setSelectedSeatIds([]);
    setConfirmedOrder(null);
    setActiveView('booking');
    await loadSeatMap(show.id);
  };

  const handleToggleSeat = (seat) => {
    if (activeHold) {
      addToast('You already have an active hold. Pay or release it before changing seats.', 'warn');
      return;
    }
    if (seat.status !== 'available') return;

    const maxSeats = selectedShow?.maxSeatsPerHold || 6;
    setSelectedSeatIds((prev) => {
      if (prev.includes(seat.seatId)) {
        return prev.filter((id) => id !== seat.seatId);
      }
      if (prev.length >= maxSeats) {
        addToast(`You can select up to ${maxSeats} seats per booking.`, 'warn');
        return prev;
      }
      return [...prev, seat.seatId].sort();
    });
  };

  const handleBestAvailable = async (count, tier) => {
    if (!selectedShow?.id || activeHold) return;
    setBestLoading(true);
    try {
      const data = await api.bestSeats(selectedShow.id, count, tier);
      setSelectedSeatIds(data.seatIds || []);
      addToast(`Selected best available: ${(data.seatIds || []).join(', ')}`, 'success');
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setBestLoading(false);
    }
  };

  const performHold = useCallback(
    async (tok = auth?.token) => {
      if (!selectedShow?.id || selectedSeatIds.length === 0) return;
      setHoldingLoading(true);
      try {
        const res = await api.createHold(selectedShow.id, selectedSeatIds, tok);
        setActiveHold(res.hold);
        setSelectedSeatIds([]);
        setActiveHoldCount((c) => Math.max(1, c));
        syncServerTime(res.serverTime);
        addToast(
          `Locked ${res.hold.seatIds.join(', ')}! Complete payment before the timer hits 00:00.`,
          'success'
        );
        await loadSeatMap(selectedShow.id, tok);
        loadOrders(tok);
      } catch (err) {
        addToast(err.message, 'error');
        if (err.status === 409) {
          await loadSeatMap(selectedShow.id, tok);
          setSelectedSeatIds((prev) =>
            prev.filter((id) => !(err.details?.conflictingSeats || []).includes(id))
          );
        }
      } finally {
        setHoldingLoading(false);
      }
    },
    [auth?.token, selectedShow?.id, selectedSeatIds, syncServerTime, addToast, loadSeatMap, loadOrders]
  );

  const handleHoldClick = () => {
    if (!auth?.token) {
      setPendingAction('hold');
      setShowAuthModal(true);
      return;
    }
    performHold(auth.token);
  };

  const handleAuthenticated = async (newAuth) => {
    setAuth(newAuth);
    saveStoredAuth(newAuth);
    addToast(`Signed in as ${newAuth.user.name}.`, 'success');
    await loadOrders(newAuth.token);
    if (selectedShow?.id) {
      await loadSeatMap(selectedShow.id, newAuth.token);
    }
    if (pendingAction === 'hold') {
      setPendingAction(null);
      setTimeout(() => performHold(newAuth.token), 80);
    }
  };

  const handleLogout = () => {
    clearStoredAuth();
    setAuth(null);
    setActiveHold(null);
    setOrders([]);
    setLedger([]);
    setActiveHoldCount(0);
    if (selectedShow?.id) {
      loadSeatMap(selectedShow.id, null);
    }
    addToast('Signed out.', 'success');
  };

  const handleReleaseHold = async () => {
    if (!activeHold || !auth?.token) return;
    setReleasingLoading(true);
    try {
      await api.releaseHold(activeHold.id, auth.token);
      setActiveHold(null);
      addToast('Hold released — seats are back on sale.', 'success');
      await loadSeatMap(selectedShow.id, auth.token);
      loadOrders(auth.token);
    } catch (err) {
      addToast(err.message, 'error');
    } finally {
      setReleasingLoading(false);
    }
  };

  const handleHoldExpiredLocal = useCallback(() => {
    if (!activeHold) return;
    setActiveHold(null);
    addToast('Your hold timer expired — unpaid seats returned back on sale.', 'warn');
    if (selectedShow?.id) {
      loadSeatMap(selectedShow.id, auth?.token);
    }
    loadOrders(auth?.token);
  }, [activeHold, addToast, selectedShow?.id, loadSeatMap, auth?.token, loadOrders]);

  const handlePaymentSuccess = async (res) => {
    setShowCheckoutModal(false);
    setActiveHold(null);
    setConfirmedOrder(res.order);
    addToast(`Payment confirmed! Order ${res.order.orderNumber} issued.`, 'success');
    await Promise.all([
      loadSeatMap(selectedShow.id, auth?.token),
      loadOrders(auth?.token),
      loadShows(),
    ]);
  };

  const handleHoldLostInCheckout = async (message) => {
    setShowCheckoutModal(false);
    setActiveHold(null);
    addToast(message, 'warn');
    await Promise.all([
      loadSeatMap(selectedShow.id, auth?.token),
      loadOrders(auth?.token),
      loadShows(),
    ]);
  };

  return (
    <div className="app-shell">
      <Navbar
        activeView={activeView}
        onNavigate={(view) => {
          setActiveView(view);
          if (view === 'shows') loadShows();
          if (view === 'tickets') loadOrders(auth?.token);
        }}
        user={auth?.user}
        onOpenAuth={() => setShowAuthModal(true)}
        onLogout={handleLogout}
        socketConnected={socketConnected}
        activeHoldCount={activeHoldCount}
        orderCount={orders.length}
      />

      <main className="main-content">
        {activeView === 'shows' && (
          <ShowList
            shows={shows}
            loading={showsLoading}
            onSelectShow={handleSelectShow}
            onOpenLab={() => setActiveView('lab')}
          />
        )}

        {activeView === 'booking' && selectedShow && (
          <div className="container">
            <div className="booking-topbar">
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setActiveView('shows');
                    loadShows();
                  }}
                >
                  <ArrowLeft size={14} />
                  Shows
                </button>
                <div className="booking-title-group">
                  <h1>{selectedShow.title}</h1>
                  <p>
                    {selectedShow.venue}, {selectedShow.city} · Doors {selectedShow.doorsOpen}
                  </p>
                </div>
              </div>

              <div className="stats-strip">
                <div className="stat-chip">
                  <span className="tier-dot" style={{ background: '#10b981' }} />
                  <span>Free</span>
                  <strong>{counts.available}</strong>
                </div>
                <div className="stat-chip">
                  <Clock size={13} color="#f59e0b" />
                  <span>Held</span>
                  <strong>{counts.held}</strong>
                </div>
                <div className="stat-chip">
                  <Users size={13} color="#ef4444" />
                  <span>Sold</span>
                  <strong>{counts.sold}</strong>
                </div>
              </div>
            </div>

            {confirmedOrder && (
              <div className="alert alert-success" style={{ marginBottom: 18, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <CheckCircle2 size={20} />
                  <div>
                    <strong>Tickets Confirmed — Order {confirmedOrder.orderNumber}</strong>
                    <div style={{ fontSize: 12 }}>
                      Seats: {confirmedOrder.seatIds.join(', ')} · Paid ${confirmedOrder.totalAmount.toFixed(2)}
                    </div>
                  </div>
                </div>
                <button
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    setActiveView('tickets');
                    loadOrders(auth?.token);
                  }}
                >
                  <Ticket size={14} />
                  View Digital Passes
                </button>
              </div>
            )}

            {seatMapLoading && seats.length === 0 ? (
              <div className="panel-card empty-state-compact">Loading live arena seat map...</div>
            ) : (
              <div className="booking-layout">
                <SeatMap
                  show={selectedShow}
                  seats={seats}
                  selectedSeatIds={selectedSeatIds}
                  onToggleSeat={handleToggleSeat}
                  onBestAvailable={handleBestAvailable}
                  recentUpdatedIds={recentUpdatedIds}
                  activeHold={activeHold}
                  bestLoading={bestLoading}
                />

                <HoldSidebar
                  show={selectedShow}
                  selectedSeats={selectedSeats}
                  activeHold={activeHold}
                  serverOffsetMs={serverOffsetMs}
                  onRemoveSeat={(id) => setSelectedSeatIds((prev) => prev.filter((x) => x !== id))}
                  onHoldSeats={handleHoldClick}
                  onReleaseHold={handleReleaseHold}
                  onProceedToCheckout={() => setShowCheckoutModal(true)}
                  onHoldExpiredLocal={handleHoldExpiredLocal}
                  holdingLoading={holdingLoading}
                  releasingLoading={releasingLoading}
                />
              </div>
            )}
          </div>
        )}

        {activeView === 'tickets' && (
          <MyTicketsView
            orders={orders}
            ledger={ledger}
            loading={ordersLoading}
            user={auth?.user}
            onOpenAuth={() => setShowAuthModal(true)}
            onBrowseShows={() => setActiveView('shows')}
          />
        )}

        {activeView === 'lab' && (
          <ConcurrencyLab
            shows={shows}
            onAfterStressTest={() => {
              loadShows();
              if (selectedShow?.id) loadSeatMap(selectedShow.id, auth?.token);
            }}
          />
        )}
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <span>StagePass — Concert Seat Booking Service (MERN + Socket.IO)</span>
          <span>
            Invariant: Each seat sold to at most one person · Zero charge without a valid seat
          </span>
        </div>
      </footer>

      {showAuthModal && (
        <AuthModal
          currentUser={auth?.user}
          onClose={() => {
            setShowAuthModal(false);
            setPendingAction(null);
          }}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {showCheckoutModal && activeHold && (
        <CheckoutModal
          hold={activeHold}
          show={selectedShow}
          user={auth?.user}
          token={auth?.token}
          onClose={() => setShowCheckoutModal(false)}
          onSuccess={handlePaymentSuccess}
          onHoldLost={handleHoldLostInCheckout}
        />
      )}

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
