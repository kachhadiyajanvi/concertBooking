import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server as SocketIOServer } from 'socket.io';
import { env } from './config/env.js';
import { connectDatabase, disconnectDatabase, getDbMode } from './config/db.js';
import { seedShowsIfEmpty } from './services/seedService.js';
import { startHoldExpirySweeper, stopHoldExpirySweeper } from './services/bookingService.js';
import { setSocketIO } from './services/socketService.js';
import authRoutes from './routes/authRoutes.js';
import showRoutes from './routes/showRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import labRoutes from './routes/labRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function bootstrap() {
  await connectDatabase();
  await seedShowsIfEmpty();

  const app = express();
  const server = http.createServer(app);

  const allowedOrigins = env.clientOrigin
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const io = new SocketIOServer(server, {
    cors: {
      origin: env.nodeEnv === 'production' ? allowedOrigins : true,
      methods: ['GET', 'POST'],
    },
  });

  setSocketIO(io);

  io.on('connection', (socket) => {
    socket.on('show:join', (showId) => {
      if (typeof showId === 'string' && showId.trim()) {
        socket.join(`show:${showId.trim()}`);
      }
    });
    socket.on('show:leave', (showId) => {
      if (typeof showId === 'string' && showId.trim()) {
        socket.leave(`show:${showId.trim()}`);
      }
    });
  });

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(
    cors({
      origin: env.nodeEnv === 'production' ? allowedOrigins : true,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Lightweight rate limiter on API routes (generous enough for interactive seat picking + lab tests)
  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: true,
      legacyHeaders: false,
      skip: (req) => req.path.startsWith('/lab/'),
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      dbMode: getDbMode(),
      uptimeSeconds: Math.round(process.uptime()),
      serverTime: new Date().toISOString(),
      config: {
        holdDurationSeconds: env.holdDurationSeconds,
        maxSeatsPerHold: env.maxSeatsPerHold,
        sweepIntervalMs: env.sweepIntervalMs,
      },
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/shows', showRoutes);
  app.use('/api', bookingRoutes);
  app.use('/api', labRoutes);

  // Serve built React frontend in single-service production deployment
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      res.sendFile(path.join(clientDistPath, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  startHoldExpirySweeper();

  server.listen(env.port, () => {
    console.log(`[Server] Concert Seat Booking API listening on http://localhost:${env.port}`);
  });

  const gracefulShutdown = async () => {
    console.log('\n[Server] Shutting down gracefully...');
    stopHoldExpirySweeper();
    io.close();
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

bootstrap().catch((err) => {
  console.error('[Fatal] Server failed to start:', err);
  process.exit(1);
});
