// Line chart for every daily price in the last 7 days.
import { useEffect, useId, useRef, useState } from 'react';
import { money } from '../util/formatHelpers';

const HISTORY_DAYS = 7;

export interface TrendPoint {
  date: string;
  value: number;
}

// Percent change from the first point in the window to the last. Null when there isn't a line yet.
export function percentChange(values: number[]): number | null {
  const first = values[0];
  const last = values[values.length - 1];
  if (first === undefined || last === undefined || values.length < 2 || first === 0) return null;
  return ((last - first) / first) * 100;
}

export function formatChange(change: number | null): string {
  if (change === null) return 'No change yet';
  const sign = change > 0 ? '+' : '';
  return `${sign}${change.toFixed(1)}%`;
}

// Dollar move and percent move across the points, e.g. "-$85.63 (-2.7%)"
export function formatMove(values: number[]): string {
  const first = values[0];
  const last = values[values.length - 1];
  const change = percentChange(values);
  if (first === undefined || last === undefined || change === null) return 'No change yet';
  return `${money(last - first)} (${formatChange(change)})`;
}

export function shortDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

// Every point from the last 7 days, including today. Older days are dropped.
export function last7Days<T extends { date: string }>(points: T[]): T[] {
  const cutoff = new Date();
  cutoff.setUTCDate(cutoff.getUTCDate() - (HISTORY_DAYS - 1));
  const iso = cutoff.toISOString().slice(0, 10);
  return points.filter((point) => point.date >= iso);
}

function axisLabel(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    const digits = abs >= 10000 ? 0 : 1;
    return `${value < 0 ? '-' : ''}$${(abs / 1000).toFixed(digits)}K`;
  }
  return money(value);
}

export function TrendLine({ points, stroke, empty }: { points: TrendPoint[]; stroke: string; empty: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const gradientId = useId();
  const [width, setWidth] = useState(640);
  const [active, setActive] = useState<number | null>(null);
  const hasPoints = points.length > 0;

  // The chart is drawn at the width it is given, so text never shrinks on a phone and it fills a wide card
  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const measure = (value: number) => setWidth(Math.max(240, Math.round(value)));
    measure(element.clientWidth || 640);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) measure(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPoints]);

  if (!hasPoints) return <p className="trend-empty">{empty}</p>;

  const compact = width < 420;
  const height = compact ? 200 : 260;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padLeft = compact ? 46 : 56;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 30;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const labelEvery = Math.max(1, Math.ceil(points.length / (compact ? 4 : 6)));

  const coords = points.map((point, index) => {
    const x = padLeft + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
    const y = padTop + (1 - (point.value - min) / span) * innerH;
    return { x, y, point };
  });
  const path = coords.map((spot, index) => `${index === 0 ? 'M' : 'L'}${spot.x.toFixed(1)} ${spot.y.toFixed(1)}`).join(' ');
  const first = coords[0];
  const last = coords[coords.length - 1];
  const area = first && last ? `${path} L${last.x.toFixed(1)} ${padTop + innerH} L${first.x.toFixed(1)} ${padTop + innerH} Z` : '';
  const ticks = [max, min + span / 2, min];
  const shown = active === null ? null : coords[active] ?? null;

  function pick(event: React.PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * width;
    let nearest = 0;
    coords.forEach((spot, index) => {
      if (Math.abs(spot.x - x) < Math.abs((coords[nearest]?.x ?? 0) - x)) nearest = index;
    });
    setActive(nearest);
  }

  function onKey(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'ArrowRight') setActive((current) => Math.min(points.length - 1, (current ?? -1) + 1));
    else if (event.key === 'ArrowLeft') setActive((current) => Math.max(0, (current ?? points.length) - 1));
    else if (event.key === 'Escape') setActive(null);
    else return;
    event.preventDefault();
  }

  return (
    <div
      className="trend"
      ref={wrapRef}
      tabIndex={0}
      role="group"
      aria-label={`Daily prices for the last 7 days, from ${money(values[0] ?? 0)} to ${money(values[values.length - 1] ?? 0)}. Use the arrow keys to read each day.`}
      onKeyDown={onKey}
      onBlur={() => setActive(null)}
    >
      <svg
        className="trend-chart"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
        onPointerMove={pick}
        onPointerDown={pick}
        onPointerLeave={() => setActive(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => {
          const y = padTop + (1 - (tick - min) / span) * innerH;
          return (
            <g key={tick}>
              <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="var(--line)" strokeWidth="1" strokeDasharray="3 4" />
              <text x="0" y={y + 4} fill="var(--muted)" fontSize="11">{axisLabel(tick)}</text>
            </g>
          );
        })}
        {points.length > 1 ? <path className="trend-area" d={area} fill={`url(#${gradientId})`} /> : null}
        <path className="trend-line" d={path} pathLength={1} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {shown ? <line x1={shown.x} x2={shown.x} y1={padTop} y2={padTop + innerH} stroke="var(--line-strong)" strokeWidth="1" /> : null}
        {coords.map((spot, index) => (
          <g key={spot.point.date}>
            <circle className="trend-dot" cx={spot.x} cy={spot.y} r={active === index ? 6 : 3.5} fill={stroke} stroke="var(--card)" strokeWidth="2" />
            {index % labelEvery === 0 || index === coords.length - 1 ? (
              <text x={spot.x} y={height - 8} fill="var(--muted)" fontSize="10" textAnchor={index === 0 ? 'start' : index === coords.length - 1 ? 'end' : 'middle'}>
                {shortDate(spot.point.date)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      {shown ? (
        <div className="trend-tip" style={{ left: Math.min(Math.max(shown.x, 56), width - 56), top: Math.max(shown.y - 12, 8) }} role="status">
          <strong>{money(shown.point.value)}</strong>
          <span>{shortDate(shown.point.date)}</span>
        </div>
      ) : null}
      <ul className="sr-only">
        {points.map((point) => (
          <li key={point.date}>{`${shortDate(point.date)}: ${money(point.value)}`}</li>
        ))}
      </ul>
    </div>
  );
}
