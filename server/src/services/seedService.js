import { Show } from '../models/Show.js';
import { Seat } from '../models/Seat.js';

const ROW_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

const SHOW_DEFINITIONS = [
  {
    slug: 'aurora-world-tour-2026',
    title: 'Aurora: Starlight Stadium Tour',
    artist: 'Aurora',
    tour: 'World Tour 2026',
    venue: 'Horizon National Arena',
    city: 'Mumbai',
    eventDate: new Date('2026-12-30T14:00:00.000Z'), // 7:30 PM IST
    doorsOpen: '5:30 PM',
    badge: 'ON SALE NOW',
    accent: '#8b5cf6',
    accentSecondary: '#ec4899',
    description:
      'A 360-degree immersive light-and-sound stadium experience featuring full orchestral arrangements and fan-favorite anthems.',
    currency: 'USD',
    holdDurationSeconds: 180,
    maxSeatsPerHold: 6,
    convenienceFeeRate: 0.06,
    sections: [
      {
        code: 'VIP',
        name: 'VIP Front Pit',
        tier: 'VIP',
        color: '#f59e0b',
        price: 299,
        rows: 3,
        seatsPerRow: 12,
        description: 'Closest to main stage with soundcheck access & lounge entry',
      },
      {
        code: 'FLR',
        name: 'Floor Center',
        tier: 'FLOOR',
        color: '#8b5cf6',
        price: 179,
        rows: 5,
        seatsPerRow: 14,
        description: 'Direct sightline on the arena floor right behind the VIP pit',
      },
      {
        code: 'LWL',
        name: 'Lower Bowl West',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 119,
        rows: 5,
        seatsPerRow: 10,
        description: 'Elevated side-angle acoustics along the west lower deck',
      },
      {
        code: 'LWR',
        name: 'Lower Bowl East',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 119,
        rows: 5,
        seatsPerRow: 10,
        description: 'Elevated side-angle acoustics along the east lower deck',
      },
      {
        code: 'UPR',
        name: 'Upper Balcony',
        tier: 'UPPER',
        color: '#10b981',
        price: 69,
        rows: 6,
        seatsPerRow: 16,
        description: 'Panoramic full-arena lightshow view at best value',
      },
    ],
  },
  {
    slug: 'solaris-symphony-live',
    title: 'Solaris Live Symphony',
    artist: 'The Solaris Ensemble',
    tour: 'Electric Echoes',
    venue: 'Grand Civic Amphitheatre',
    city: 'Bengaluru',
    eventDate: new Date('2027-01-16T13:30:00.000Z'),
    doorsOpen: '5:00 PM',
    badge: 'SELLING FAST',
    accent: '#06b6d4',
    accentSecondary: '#3b82f6',
    description:
      'An 80-piece live symphony meets analog synths under the open night sky for one unforgettable evening.',
    currency: 'USD',
    holdDurationSeconds: 180,
    maxSeatsPerHold: 6,
    convenienceFeeRate: 0.06,
    sections: [
      {
        code: 'VIP',
        name: 'Orchestra Pit',
        tier: 'VIP',
        color: '#f59e0b',
        price: 249,
        rows: 2,
        seatsPerRow: 12,
        description: 'Front-row acoustic sweet spot directly facing the conductor',
      },
      {
        code: 'FLR',
        name: 'Main Floor',
        tier: 'FLOOR',
        color: '#8b5cf6',
        price: 149,
        rows: 4,
        seatsPerRow: 14,
        description: 'Reserved cushioned floor seating with crisp center imaging',
      },
      {
        code: 'LWL',
        name: 'Mezzanine West',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 99,
        rows: 4,
        seatsPerRow: 10,
        description: 'First balcony tier overlooking the stage left wings',
      },
      {
        code: 'LWR',
        name: 'Mezzanine East',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 99,
        rows: 4,
        seatsPerRow: 10,
        description: 'First balcony tier overlooking the stage right wings',
      },
      {
        code: 'UPR',
        name: 'Sky Terrace',
        tier: 'UPPER',
        color: '#10b981',
        price: 59,
        rows: 4,
        seatsPerRow: 16,
        description: 'Elevated amphitheatre terrace with skyline backdrop',
      },
    ],
  },
  {
    slug: 'midnight-pulse-festival',
    title: 'Midnight Pulse: Arena Finale',
    artist: 'Neon Drift & Friends',
    tour: 'Afterglow Series',
    venue: 'Metro Dome Stadium',
    city: 'Delhi NCR',
    eventDate: new Date('2027-02-06T15:00:00.000Z'),
    doorsOpen: '6:30 PM',
    badge: 'FINAL NIGHT',
    accent: '#ec4899',
    accentSecondary: '#f97316',
    description:
      'High-energy electronic headline sets, synchronized pyrotechnics, and surprise special guests closing out the season.',
    currency: 'USD',
    holdDurationSeconds: 180,
    maxSeatsPerHold: 6,
    convenienceFeeRate: 0.06,
    sections: [
      {
        code: 'VIP',
        name: 'Diamond Stage Deck',
        tier: 'VIP',
        color: '#f59e0b',
        price: 329,
        rows: 2,
        seatsPerRow: 12,
        description: 'Elevated stage-front VIP zone with express lane entry',
      },
      {
        code: 'FLR',
        name: 'Laser Floor',
        tier: 'FLOOR',
        color: '#8b5cf6',
        price: 189,
        rows: 4,
        seatsPerRow: 14,
        description: 'Dead-center under the overhead laser canopy',
      },
      {
        code: 'LWL',
        name: 'West Club Tier',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 129,
        rows: 4,
        seatsPerRow: 10,
        description: 'Reserved club seats with quick concourse access',
      },
      {
        code: 'LWR',
        name: 'East Club Tier',
        tier: 'LOWER',
        color: '#06b6d4',
        price: 129,
        rows: 4,
        seatsPerRow: 10,
        description: 'Reserved club seats with quick concourse access',
      },
      {
        code: 'UPR',
        name: 'Dome Balcony',
        tier: 'UPPER',
        color: '#10b981',
        price: 75,
        rows: 4,
        seatsPerRow: 16,
        description: 'Full dome lighting spectacle from the upper deck',
      },
    ],
  },
];

const TIER_BASE_SCORE = {
  VIP: 4000,
  FLOOR: 3000,
  LOWER: 2000,
  UPPER: 1000,
};

function buildSeatsForShow(show) {
  const docs = [];
  for (const section of show.sections) {
    const center = (section.seatsPerRow + 1) / 2;
    for (let r = 0; r < section.rows; r++) {
      const rowLabel = ROW_LETTERS[r];
      for (let s = 1; s <= section.seatsPerRow; s++) {
        const seatNumPadded = String(s).padStart(2, '0');
        const seatId = `${section.code}-${rowLabel}-${seatNumPadded}`;
        const distanceFromCenter = Math.abs(s - center);
        const rankScore =
          TIER_BASE_SCORE[section.tier] - r * 50 - Math.round(distanceFromCenter * 5);

        docs.push({
          showId: show._id,
          seatId,
          sectionCode: section.code,
          sectionName: section.name,
          tier: section.tier,
          row: rowLabel,
          number: s,
          price: section.price,
          rankScore,
          status: 'available',
          holdId: null,
          heldBy: null,
          holdExpiresAt: null,
          orderId: null,
          soldTo: null,
          soldAt: null,
          version: 0,
        });
      }
    }
  }
  return docs;
}

export async function seedShowsIfEmpty() {
  let seededCount = 0;

  for (const def of SHOW_DEFINITIONS) {
    const existing = await Show.findOne({ slug: def.slug });
    if (existing) {
      const seatCount = await Seat.countDocuments({ showId: existing._id });
      if (seatCount === 0) {
        const seats = buildSeatsForShow(existing);
        await Seat.insertMany(seats, { ordered: true });
      }
      continue;
    }

    const sections = def.sections.map((s) => ({
      ...s,
      totalSeats: s.rows * s.seatsPerRow,
    }));
    const totalSeats = sections.reduce((sum, s) => sum + s.totalSeats, 0);

    const show = await Show.create({
      ...def,
      sections,
      totalSeats,
    });

    const seats = buildSeatsForShow(show);
    await Seat.insertMany(seats, { ordered: true });
    seededCount++;
  }

  if (seededCount > 0) {
    console.log(`[Seed] Created ${seededCount} concerts with full tiered seat maps.`);
  }
}
