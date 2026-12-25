# StagePass — Concert Seat Booking Service (MERN)

A production-oriented **MERN stack** (MongoDB, Express, React, Node.js + Socket.IO) concert seat booking service built around two non-negotiable guarantees:

1. **A seat can never be sold to two people.**
2. **Nobody should pay for a seat they do not get.**

People can browse live concert availability, pick seats on an interactive tiered stadium map (or use **Best Available** to select adjacent seats), hold them for a limited time window while they pay, watch unpaid holds expire and automatically return to sale, and complete checkout safely — even when dozens of buyers race for the exact same seat at the exact same millisecond.

---

## Design Note — 50,000 Seats & 500,000 People in the First 10 Minutes

* **Virtual Waiting Room & Edge Admission Control:** Put a CDN, edge rate limiter, and FIFO virtual waiting room (Redis sorted-set queue with signed admission tokens) in front of the booking API. Only admit a controlled wave (e.g., 5,000–10,000 active shoppers at once) into seat selection so 500,000 arriving users never stampede the primary database simultaneously.
* **CDN-Cached Arena Map & Redis Live Status Layer:** Serve the static 50,000-seat geometry from a CDN and keep live seat availability (`available` / `held` / `sold`) in Redis hashes/bitmaps partitioned by section. Broadcast incremental seat-diff events over sharded WebSockets/SSE so 95%+ of read traffic never hits MongoDB.
* **Sharded Atomic Locking + Database Uniqueness Backstop:** Partition inventory by `(showId, sectionCode)` and process holds through atomic conditional writes (Redis short-lease gate + MongoDB ACID transactions). Enforce a hard unique compound index on `Ticket({ showId, seatId })` and `Order({ holdId })` so double-selling is physically impossible even under race conditions, network retries, or application bugs.
* **Reliable Self-Expiring Holds (No Slow TTL Reliance):** Because database TTL background sweeps run roughly once a minute, enforce expiration with three layers: (1) lazy read/write checks (`holdExpiresAt <= now`) so expired seats become immediately visible and claimable, (2) atomic payment rejection if `holdExpiresAt <= now`, and (3) a distributed sweeper worker emitting expiry events every 1–2 seconds to push freed seats to all connected clients.
* **3-Phase Idempotent Checkout & Compensating Refunds:** Require a client `Idempotency-Key` on every payment call. **Phase 1** atomically locks the hold into `confirming` with a 30-second grace lease (rejecting expired holds before charging). **Phase 2** invokes the payment gateway *outside* any database transaction so locks are never held over slow network calls. **Phase 3** atomically marks seats `sold`, issues unique `Ticket` documents, and records `Order` + `PaymentLedger`; if finalization ever fails after a charge succeeds, an immediate automatic compensating refund runs so nobody ever pays for a seat they did not receive.
* **Horizontal Scaling, Backpressure & Continuous Reconciliation:** Run stateless auto-scaled Node.js API replicas behind a load balancer, apply circuit breakers and jittered retries around `WriteConflict` / gateway timeouts, and monitor real-time invariants (`soldSeats === tickets`, `chargedLedgers === paidOrders`, hold sweeper lag, p99 lock latency) with automated reconciliation alerts.

---

## Key Features Implemented

### Core Booking & Correctness
- **Interactive Stadium Seat Map**: Tiered seating (`VIP`, `Floor`, `Lower Bowl West/East`, `Upper Balcony`), tier filtering, hover seat inspector, real-time Socket.IO updates, and **Best Available** contiguous seat picker.
- **All-or-Nothing Atomic Holds**: Holds run inside MongoDB ACID transactions with sorted seat IDs (prevents lock-ordering deadlocks) and automatic jittered retry on `TransientTransactionError` / `WriteConflict`. If even one seat in a multi-seat request is unavailable, zero seats are held (`409 Conflict`).
- **Automatic Hold Expiry**: 3-layer expiry (lazy read/write checks + atomic guard at checkout + active 2s background sweeper pushing freed seats over Socket.IO).
- **3-Phase Safe Payment & Idempotency**:
  - `Idempotency-Key` header prevents duplicate charges on double clicks or retries.
  - Phase 1 grace lease protects valid payments from expiring mid-flight while rejecting already-expired holds with `410 Gone` (`$0` charged).
  - Demo Payment Simulator in Checkout lets you verify **Approve**, **Card Decline (402 — hold preserved)**, **Slow Gateway (3.5s grace lock)**, and **Post-Charge Failure → Automatic Refund**.
- **My Tickets & Audit Ledger**: Digital concert passes with deterministic SVG barcodes, unique ticket codes, and a full payment audit ledger (`charged`, `declined`, `refunded`).
- **Built-in Concurrency Stress Test Lab**: Launch 10–100 simultaneous buyers at the exact same seat right from the UI and inspect exact winner count, `409` conflicts, p95 latency, and live MongoDB invariant checks.

---

## Project Structure

```
concert-booking/
├── package.json                 # Root helper scripts (dev, build, start, test:concurrency)
├── scripts/dev.js               # Starts server + client together cleanly
├── server/
│   ├── src/
│   │   ├── index.js             # Express + HTTP + Socket.IO + production static serving
│   │   ├── config/
│   │   │   ├── env.js
│   │   │   └── db.js            # MONGODB_URI (Atlas/prod) or zero-config MongoMemoryReplSet
│   │   ├── models/              # User, Show, Seat, Hold, Order, Ticket, PaymentLedger
│   │   ├── services/
│   │   │   ├── bookingService.js    # Atomic holds, release, 3-phase payment, expiry sweeper
│   │   │   ├── paymentGateway.js    # PaymentIntent-style simulator with refund support
│   │   │   ├── integrityService.js  # Live MongoDB invariant verification
│   │   │   ├── seedService.js       # Seeds 3 realistic concerts & tiered seat maps
│   │   │   └── socketService.js     # Real-time Socket.IO room broadcasts
│   │   ├── middleware/          # JWT + guest session auth, error handling
│   │   ├── routes/              # authRoutes, showRoutes, bookingRoutes, labRoutes
│   │   └── utils/               # errors.js, txRetry.js
│   └── scripts/
│       └── test-concurrency.js  # Automated 7-test concurrency & safety verification suite
└── client/
    ├── vite.config.js           # Dev proxy for /api and /socket.io
    └── src/
        ├── App.jsx
        ├── index.css
        ├── lib/                 # api.js, socket.js, auth.js
        └── components/          # Navbar, ShowList, SeatMap, HoldSidebar, CheckoutModal,
                                 # MyTicketsView, ConcurrencyLab, AuthModal, Toast
```

---

## Quick Start (Local)

Requires **Node.js 18+**. Zero external database setup is needed locally — if `MONGODB_URI` is left blank, the server automatically starts a real in-memory **MongoDB Replica Set** (`MongoMemoryReplSet`) so ACID transactions and unique indexes behave identically to MongoDB Atlas.

```bash
# 1. Install dependencies (root, server, client)
npm run install:all

# 2. Run both backend (port 5000) and frontend (port 5173)
npm run dev
```

*(On Windows PowerShell where script execution policy blocks `npm.ps1`, use `npm.cmd` instead of `npm`.)*

Open **http://localhost:5173** in your browser.
Tip: Open **two browser tabs** (or an incognito window) with two different guest names and click the exact same seat to watch real-time locking and conflict protection live!

---

## Run the Automated Concurrency Test Suite

```bash
npm run test:concurrency
```

This runs **7 automated tests** against real MongoDB transactions:
1. **50 concurrent buyers** racing for the exact same seat → asserts exactly `1` winner and `49` `409 Conflict` responses.
2. **Concurrent duplicate payment** with the same `Idempotency-Key` → asserts exactly `1` charge, `1` Order, `1` Ticket.
3. **Overlapping multi-seat batch holds** → asserts all-or-nothing atomicity (losing batch holds 0 seats).
4. **Hold expiry + late payment** → asserts payment returns `410 Gone`, `$0` charged, seat returns to `available`.
5. **Declined card compensation** → asserts hold stays active on `402`, `$0` charged, retry succeeds.
6. **Post-charge database failure** → asserts automatic compensating refund executes and frees the seat.
7. **Full MongoDB invariant audit** → asserts zero duplicates, `soldSeats === tickets`, `chargedLedgers === paidOrders`, and exact seat partition counts.

---

## API Overview

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, DB mode, config |
| `POST` | `/api/auth/guest` | Issue a guest JWT session |
| `POST` | `/api/auth/register` | Register a user account (bcrypt + JWT) |
| `POST` | `/api/auth/login` | Sign in with email/password |
| `GET` | `/api/shows` | List shows with live free/held/sold counts |
| `GET` | `/api/shows/:showId/seats` | Full seat map + caller's active hold + server timestamp |
| `GET` | `/api/shows/:showId/best-seats?count=2&tier=VIP` | Suggest best contiguous available seats |
| `POST` | `/api/shows/:showId/holds` | Atomically hold seat(s) (`all-or-nothing`) |
| `DELETE` | `/api/holds/:holdId` | Release an active hold early |
| `POST` | `/api/holds/:holdId/pay` | 3-phase checkout (requires `Idempotency-Key` header) |
| `GET` | `/api/me/holds` | Caller's active holds |
| `GET` | `/api/me/orders` | Caller's confirmed orders, tickets & payment ledger |
| `GET` | `/api/integrity?showId=...` | Live MongoDB invariant audit report |
| `POST` | `/api/lab/stress-test` | Fire N concurrent buyers at a single seat |

---

## Deploying Live (Production Checklist)

1. Provision a **MongoDB Atlas** cluster (replica set — required for multi-document ACID transactions).
2. Configure environment variables on your host (Render / Railway / Fly.io / AWS / VPS) using `server/.env.example`:
   ```env
   NODE_ENV=production
   PORT=5000
   MONGODB_URI=mongodb+srv://<user>:<pass>@cluster.mongodb.net/concert-booking?retryWrites=true&w=majority
   JWT_SECRET=<strong-random-64-char-secret>
   CLIENT_ORIGIN=https://your-domain.com
   ENABLE_LAB_ENDPOINTS=false
   ```
3. Build the React frontend and start the single-service Express server (it automatically serves `client/dist`):
   ```bash
   npm run build
   npm start
   ```
4. Replace `server/src/services/paymentGateway.js` with your real Stripe/Razorpay SDK using the same `idempotencyKey` and compensating refund hook already wired in `bookingService.js`.
5. For multi-instance horizontal scaling, attach the Socket.IO Redis adapter (`@socket.io/redis-adapter`) and move the hold expiry sweeper into a leader-elected worker or Redis keyspace/queue job.
