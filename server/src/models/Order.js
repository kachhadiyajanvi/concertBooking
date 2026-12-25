import mongoose from 'mongoose';

const orderSeatSchema = new mongoose.Schema(
  {
    seatId: { type: String, required: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    tier: { type: String, required: true },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    price: { type: Number, required: true },
    ticketCode: { type: String, default: '' },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    showId: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true, index: true },
    // Guarantees at most one order can ever be created from a single hold
    holdId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hold', required: true, unique: true },
    userId: { type: String, required: true, index: true },
    userName: { type: String, default: 'Guest' },
    userEmail: { type: String, default: '' },
    seatIds: { type: [String], required: true },
    seatsSnapshot: { type: [orderSeatSchema], default: [] },
    subtotal: { type: Number, required: true },
    serviceFee: { type: Number, required: true },
    totalAmount: { type: Number, required: true },
    currency: { type: String, default: 'USD' },
    status: { type: String, enum: ['paid', 'failed', 'refunded'], default: 'paid' },
    idempotencyKey: { type: String, required: true, unique: true },
    paymentGatewayRef: { type: String, default: null },
    refundRef: { type: String, default: null },
    cardBrand: { type: String, default: 'VISA' },
    cardLast4: { type: String, default: '4242' },
    paidAt: { type: Date, default: null },
    failureReason: { type: String, default: null },
  },
  { timestamps: true }
);

export const Order = mongoose.model('Order', orderSchema);
