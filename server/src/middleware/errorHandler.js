import { AppError } from '../utils/errors.js';

export function notFoundHandler(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  // Zod validation error
  if (err?.name === 'ZodError') {
    return res.status(400).json({
      error: err.issues?.[0]?.message || 'Invalid request payload.',
      code: 'VALIDATION_ERROR',
      details: err.issues,
    });
  }

  // MongoDB duplicate key safeguard
  if (err?.code === 11000) {
    return res.status(409).json({
      error: 'A conflicting record already exists (protected by unique database constraint).',
      code: 'DUPLICATE_KEY',
    });
  }

  console.error('[Error]', err);
  return res.status(500).json({
    error: 'Internal server error.',
    code: 'INTERNAL_ERROR',
  });
}
