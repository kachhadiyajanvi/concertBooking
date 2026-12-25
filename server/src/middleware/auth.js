import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export function signAuthToken(payload) {
  return jwt.sign(payload, env.jwtSecret, { expiresIn: '7d' });
}

export function createGuestIdentity(name = '', email = '') {
  const shortId = crypto.randomBytes(4).toString('hex');
  const userId = `guest_${crypto.randomUUID()}`;
  const cleanName = String(name || '').trim() || `Fan ${shortId.toUpperCase()}`;
  const cleanEmail = String(email || '').trim().toLowerCase() || `fan-${shortId}@guest.stagepass.local`;
  const token = signAuthToken({
    userId,
    name: cleanName,
    email: cleanEmail,
    role: 'guest',
  });
  return {
    token,
    user: { userId, name: cleanName, email: cleanEmail, role: 'guest' },
  };
}

export function optionalAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      req.user = {
        userId: decoded.userId,
        name: decoded.name,
        email: decoded.email,
        role: decoded.role || 'user',
      };
      return next();
    } catch {
      // Ignore expired/invalid token for optional auth routes
    }
  }
  req.user = null;
  next();
}

export function requireAuth(req, _res, next) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    try {
      const decoded = jwt.verify(token, env.jwtSecret);
      req.user = {
        userId: decoded.userId,
        name: decoded.name,
        email: decoded.email,
        role: decoded.role || 'user',
      };
      return next();
    } catch {
      return next(new AppError('Invalid or expired session token. Please sign in again.', 401, 'UNAUTHORIZED'));
    }
  }
  return next(new AppError('Authentication required. Please continue as guest or sign in.', 401, 'UNAUTHORIZED'));
}
