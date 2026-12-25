import mongoose from 'mongoose';

const seatSchema = new mongoose.Schema(
  {
    showId: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true },
    seatId: { type: String, required: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    tier: { type: String, enum: ['VIP', 'FLOOR', 'LOWER', 'UPPER'], required: true },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    price: { type: Number, required: true },
    rankScore: { type: Number, default: 0 }, // Higher = better seat (for "Best Available")
    status: {
      type: String,
      enum: ['available', 'held', 'sold'],
      default: 'available',
    },
    holdId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hold', default: null },
    heldBy: { type: String, default: null },
    holdExpiresAt: { type: Date, default: null },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    soldTo: { type: String, default: null },
    soldAt: { type: Date, default: null },
    version: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Guarantees unique seat identity per show
seatSchema.index({ showId: 1, seatId: 1 }, { unique: true });
// Fast seat map queries and expiry sweeps
seatSchema.index({ showId: 1, status: 1, holdExpiresAt: 1 });
seatSchema.index({ holdId: 1 });
seatSchema.index({ showId: 1, heldBy: 1 });
seatSchema.index({ showId: 1, sectionCode: 1, row: 1, number: 1 });

export const Seat = mongoose.model('Seat', seatSchema);
