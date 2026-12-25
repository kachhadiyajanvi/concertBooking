export class AppError extends Error {
  constructor(message, statusCode = 400, code = 'BAD_REQUEST', details = null) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class SeatConflictError extends AppError {
  constructor(message, conflictingSeats = [], seatStates = []) {
    super(message, 409, 'SEAT_UNAVAILABLE', { conflictingSeats, seatStates });
    this.name = 'SeatConflictError';
  }
}

export class HoldExpiredError extends AppError {
  constructor(message = 'Your seat hold has expired and those seats were released back on sale.') {
    super(message, 410, 'HOLD_EXPIRED');
    this.name = 'HoldExpiredError';
  }
}
