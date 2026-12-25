import mongoose from 'mongoose';

const holdSeatSnapshotSchema = new mongoose.Schema(
  {
    seatId: { type: String, required: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    tier: { type: String, required: true },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    price: { type: Number, required: true },
  },
  { _id: false }
);

const holdSchema = new mongoose.Schema(
  {
    showId: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true, index: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, default: 'Guest' },
    userEmail: { type: String, default: '' },
    seatIds: { type: [String], required: true },
    seatsSnapshot: { type: [holdSeatSnapshotSchema], default: [] },
    subtotal: { type: Number, required: true },
    serviceFee: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    currency: { type: String, default: 'USD' },
    status: {
      type: String,
      enum: ['active', 'confirming', 'confirmed', 'expired', 'released', 'failed'],
      default: 'active',
    },
    expiresAt: { type: Date, required: true },
    originalExpiresAt: { type: Date, required: true },
    confirmingUntil: { type: Date, default: null },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    releaseReason: { type: String, default: null },
  },
  { timestamps: true }
);

holdSchema.index({ status: 1, expiresAt: 1 });
holdSchema.index({ status: 1, confirmingUntil: 1 });
holdSchema.index({ showId: 1, userId: 1, status: 1 });

export const Hold = mongoose.model('Hold', holdSchema);
