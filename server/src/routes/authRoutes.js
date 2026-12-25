import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { User } from '../models/User.js';
import { AppError } from '../utils/errors.js';
import { createGuestIdentity, requireAuth, signAuthToken } from '../middleware/auth.js';

const router = Router();

const guestSchema = z.object({
  name: z.string().trim().max(80).optional(),
  email: z.string().trim().email().optional().or(z.literal('')),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(100),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.').toLowerCase(),
  password: z.string().min(1, 'Password is required.'),
});

router.post('/guest', (req, res, next) => {
  try {
    const body = guestSchema.parse(req.body || {});
    const identity = createGuestIdentity(body.name, body.email);
    res.status(201).json(identity);
  } catch (err) {
    next(err);
  }
});

router.post('/register', async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const exists = await User.findOne({ email: body.email }).lean();
    if (exists) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(body.password, 10);
    const userDoc = await User.create({
      name: body.name,
      email: body.email,
      passwordHash,
      role: 'user',
    });

    const user = {
      userId: userDoc._id.toString(),
      name: userDoc.name,
      email: userDoc.email,
      role: userDoc.role,
    };
    const token = signAuthToken(user);

    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const userDoc = await User.findOne({ email: body.email });
    if (!userDoc) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const match = await bcrypt.compare(body.password, userDoc.passwordHash);
    if (!match) {
      throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
    }

    const user = {
      userId: userDoc._id.toString(),
      name: userDoc.name,
      email: userDoc.email,
      role: userDoc.role,
    };
    const token = signAuthToken(user);

    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;
