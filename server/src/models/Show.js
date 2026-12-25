import mongoose from 'mongoose';

const sectionSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    tier: { type: String, enum: ['VIP', 'FLOOR', 'LOWER', 'UPPER'], required: true },
    color: { type: String, required: true },
    price: { type: Number, required: true },
    rows: { type: Number, required: true },
    seatsPerRow: { type: Number, required: true },
    totalSeats: { type: Number, required: true },
    description: { type: String, default: '' },
  },
  { _id: false }
);

const showSchema = new mongoose.Schema(
  {
    slug: { type: String, required: true, unique: true, index: true },
    title: { type: String, required: true },
    artist: { type: String, required: true },
    tour: { type: String, default: '' },
    venue: { type: String, required: true },
    city: { type: String, required: true },
    eventDate: { type: Date, required: true },
    doorsOpen: { type: String, required: true },
    description: { type: String, default: '' },
    badge: { type: String, default: 'HIGH DEMAND' },
    accent: { type: String, default: '#8b5cf6' },
    accentSecondary: { type: String, default: '#ec4899' },
    currency: { type: String, default: 'USD' },
    holdDurationSeconds: { type: Number, default: 180 },
    maxSeatsPerHold: { type: Number, default: 6 },
    convenienceFeeRate: { type: Number, default: 0.06 },
    sections: { type: [sectionSchema], default: [] },
    totalSeats: { type: Number, required: true },
    status: { type: String, enum: ['upcoming', 'on_sale', 'sold_out'], default: 'on_sale' },
  },
  { timestamps: true }
);

export const Show = mongoose.model('Show', showSchema);
