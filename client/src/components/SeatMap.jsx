import React, { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';

function groupSeatsByRow(seats) {
  const map = new Map();
  for (const s of seats) {
    if (!map.has(s.row)) map.set(s.row, []);
    map.get(s.row).push(s);
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([row, list]) => ({
      row,
      seats: list.sort((a, b) => a.number - b.number),
    }));
}

export function SeatMap({
  show,
  seats,
  selectedSeatIds,
  onToggleSeat,
  onBestAvailable,
  recentUpdatedIds,
  activeHold,
  bestLoading,
}) {
  const [tierFilter, setTierFilter] = useState('ALL');
  const [bestCount, setBestCount] = useState(2);
  const [hovered, setHovered] = useState(null);

  const sectionSeatsMap = useMemo(() => {
    const bySection = new Map();
    for (const s of seats) {
      if (!bySection.has(s.sectionCode)) bySection.set(s.sectionCode, []);
      bySection.get(s.sectionCode).push(s);
    }
    return bySection;
  }, [seats]);

  const sections = show?.sections || [];
  const vipSections = sections.filter((s) => s.code === 'VIP');
  const floorSections = sections.filter((s) => s.code === 'FLR');
  const lowerSections = sections.filter((s) => s.code === 'LWL' || s.code === 'LWR');
  const upperSections = sections.filter((s) => s.code === 'UPR');

  const selectedSet = useMemo(() => new Set(selectedSeatIds), [selectedSeatIds]);

  function renderSectionBlock(section) {
    const secSeats = sectionSeatsMap.get(section.code) || [];
    const rows = groupSeatsByRow(secSeats);
    const freeCount = secSeats.filter((s) => s.status === 'available').length;
    const isDimmed = tierFilter !== 'ALL' && tierFilter !== section.tier;

    return (
      <div
        key={section.code}
        className={`section-block ${isDimmed ? 'dimmed' : ''}`}
      >
        <div className="section-block-header">
          <span className="section-block-title">
            <span className="tier-dot" style={{ background: section.color }} />
            {section.name}
          </span>
          <span className="section-block-meta">
            ${section.price} · {freeCount}/{secSeats.length} free
          </span>
        </div>

        <div className="seat-rows">
          {rows.map(({ row, seats: rowSeats }) => (
            <div key={row} className="seat-row">
              <span className="row-label">{row}</span>
              {rowSeats.map((seat) => {
                const isSelected = selectedSet.has(seat.seatId);
                const isHeldMine = seat.status === 'held' && seat.heldByMe;
                const isHeldOther = seat.status === 'held' && !seat.heldByMe;
                const isSold = seat.status === 'sold';
                const isUpdated = recentUpdatedIds.has(seat.seatId);

                let cls = 'seat-btn';
                if (isSold) cls += ' sold';
                else if (isHeldMine) cls += ' held-mine';
                else if (isHeldOther) cls += ' held-other';
                else if (isSelected) cls += ' selected';
                else cls += ' available';

                if (isUpdated) cls += ' pulse-update';

                const style =
                  seat.status === 'available' && !isSelected
                    ? {
                        borderColor: `${section.color}88`,
                        backgroundColor: `${section.color}20`,
                      }
                    : undefined;

                const disabled = isSold || isHeldOther || (!!activeHold && !isHeldMine);

                return (
                  <button
                    key={seat.seatId}
                    type="button"
                    className={cls}
                    style={style}
                    disabled={disabled && !isHeldMine}
                    title={`${seat.seatId} · ${section.name} · Row ${seat.row} Seat ${seat.number} · $${seat.price} (${
                      isSold
                        ? 'Sold'
                        : isHeldMine
                          ? 'Held by you'
                          : isHeldOther
                            ? 'Temporarily held'
                            : 'Available'
                    })`}
                    onClick={() => onToggleSeat(seat)}
                    onMouseEnter={() => setHovered(seat)}
                    onMouseLeave={() => setHovered((h) => (h?.seatId === seat.seatId ? null : h))}
                  >
                    {seat.number}
                  </button>
                );
              })}
              <span className="row-label">{row}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <section className="seatmap-panel">
      <div className="seatmap-toolbar">
        <div className="tier-filters">
          <button
            className={`filter-pill ${tierFilter === 'ALL' ? 'active' : ''}`}
            onClick={() => setTierFilter('ALL')}
          >
            All Tiers
          </button>
          {[
            { tier: 'VIP', label: 'VIP', color: '#f59e0b' },
            { tier: 'FLOOR', label: 'Floor', color: '#8b5cf6' },
            { tier: 'LOWER', label: 'Lower', color: '#06b6d4' },
            { tier: 'UPPER', label: 'Upper', color: '#10b981' },
          ].map((t) => (
            <button
              key={t.tier}
              className={`filter-pill ${tierFilter === t.tier ? 'active' : ''}`}
              onClick={() => setTierFilter(t.tier)}
            >
              <span className="tier-dot" style={{ background: t.color }} />
              {t.label}
            </button>
          ))}
        </div>

        <div className="best-picker">
          <select
            value={bestCount}
            onChange={(e) => setBestCount(Number(e.target.value))}
            aria-label="Number of seats for best available"
            disabled={!!activeHold}
          >
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? 'seat' : 'seats'}
              </option>
            ))}
          </select>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => onBestAvailable(bestCount, tierFilter === 'ALL' ? '' : tierFilter)}
            disabled={!!activeHold || bestLoading}
          >
            <Sparkles size={14} />
            {bestLoading ? 'Finding...' : 'Best Available'}
          </button>
        </div>
      </div>

      <div className="legend-row">
        <span className="legend-item">
          <span className="legend-swatch sw-free" />
          Available
        </span>
        <span className="legend-item">
          <span className="legend-swatch sw-selected" />
          Selected
        </span>
        <span className="legend-item">
          <span className="legend-swatch sw-mine" />
          Held by You
        </span>
        <span className="legend-item">
          <span className="legend-swatch sw-held" />
          Held by Another Fan
        </span>
        <span className="legend-item">
          <span className="legend-swatch sw-sold" />
          Sold
        </span>
      </div>

      <div className="arena-scroll">
        <div className="arena-canvas">
          <div className="stage-arc">Main Stage</div>

          {vipSections.map(renderSectionBlock)}
          {floorSections.map(renderSectionBlock)}
          {lowerSections.length > 0 && (
            <div className="lower-split">{lowerSections.map(renderSectionBlock)}</div>
          )}
          {upperSections.map(renderSectionBlock)}
        </div>
      </div>

      <div className="hover-readout">
        {hovered ? (
          <>
            <span>
              <strong className="mono" style={{ color: '#fff' }}>
                {hovered.seatId}
              </strong>{' '}
              · {hovered.sectionName} · Row {hovered.row}, Seat {hovered.number}
            </span>
            <span>
              <strong style={{ color: '#fff' }}>${hovered.price}</strong> ·{' '}
              {hovered.status === 'sold'
                ? 'Sold'
                : hovered.heldByMe
                  ? 'Held by you'
                  : hovered.status === 'held'
                    ? 'Held by another buyer'
                    : 'Available'}
            </span>
          </>
        ) : (
          <span>Hover any seat to inspect section, row, price, and live lock status.</span>
        )}
      </div>
    </section>
  );
}
