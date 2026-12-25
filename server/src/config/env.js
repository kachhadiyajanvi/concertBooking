import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Always load server/.env whether started from repo root or from server/
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGODB_URI || '',
  holdDurationSeconds: Math.max(15, Number(process.env.HOLD_DURATION_SECONDS) || 180),
  maxSeatsPerHold: Math.max(1, Math.min(10, Number(process.env.MAX_SEATS_PER_HOLD) || 6)),
  paymentGraceSeconds: Math.max(10, Number(process.env.PAYMENT_GRACE_SECONDS) || 30),
  sweepIntervalMs: Math.max(500, Number(process.env.SWEEP_INTERVAL_MS) || 2000),
  convenienceFeeRate: Math.max(0, Number(process.env.CONVENIENCE_FEE_RATE) || 0.06),
  jwtSecret: process.env.JWT_SECRET || 'stagepass-dev-secret-change-in-production',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  enableLabEndpoints: process.env.ENABLE_LAB_ENDPOINTS !== 'false',
};
