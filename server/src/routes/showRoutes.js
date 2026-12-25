import { Router } from 'express';
import { optionalAuth } from '../middleware/auth.js';
import {
  getShowSeatMap,
  listShowsWithAvailability,
  suggestBestSeats,
} from '../services/bookingService.js';

const router = Router();

router.get('/', async (_req, res, next) => {
  try {
    const shows = await listShowsWithAvailability();
    res.json({ shows, serverTime: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

router.get('/:showId/seats', optionalAuth, async (req, res, next) => {
  try {
    const data = await getShowSeatMap(req.params.showId, req.user?.userId || null);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/:showId/best-seats', optionalAuth, async (req, res, next) => {
  try {
    const count = Number(req.query.count) || 2;
    const tier = req.query.tier ? String(req.query.tier).toUpperCase() : null;
    const seatIds = await suggestBestSeats(req.params.showId, count, tier);
    res.json({ seatIds });
  } catch (err) {
    next(err);
  }
});

export default router;
