import mongoose from 'mongoose';

const paymentLedgerSchema = new mongoose.Schema(
  {
    // Guarantees payment idempotency across retries and double clicks
    idempotencyKey: { type: String, required: true, unique: true },
    showId: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true, index: true },
    holdId: { type: mongoose.Schema.Types.ObjectId, ref: 'Hold', required: true, index: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
    userId: { type: String, required: true, index: true },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'USD' },
    cardBrand: { type: String, default: 'VISA' },
    cardLast4: { type: String, default: '4242' },
    simulationMode: { type: String, default: 'approve' },
    status: {
      type: String,
      enum: ['reserved', 'charged', 'declined', 'refunded', 'aborted'],
      default: 'reserved',
    },
    gatewayRef: { type: String, default: null },
    refundRef: { type: String, default: null },
    reason: { type: String, default: null },
  },
  { timestamps: true }
);

export const PaymentLedger = mongoose.model('PaymentLedger', paymentLedgerSchema);
