import mongoose from 'mongoose';

const ticketSchema = new mongoose.Schema(
  {
    showId: { type: mongoose.Schema.Types.ObjectId, ref: 'Show', required: true },
    seatId: { type: String, required: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    userId: { type: String, required: true, index: true },
    ticketCode: { type: String, required: true, unique: true },
    sectionCode: { type: String, required: true },
    sectionName: { type: String, required: true },
    tier: { type: String, required: true },
    row: { type: String, required: true },
    number: { type: Number, required: true },
    price: { type: Number, required: true },
    issuedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

// HARD DATABASE INVARIANT: A seat can NEVER be sold to two people.
// Even under arbitrary application bugs or race conditions, MongoDB rejects duplicates.
ticketSchema.index({ showId: 1, seatId: 1 }, { unique: true });

export const Ticket = mongoose.model('Ticket', ticketSchema);
