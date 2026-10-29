// Line chart for every daily price in the last 7 days.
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
  if (points.length === 0) return <p className="trend-empty">{empty}</p>;

  const width = 640;
  const height = 260;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padLeft = 56;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 32;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;
  const labelEvery = Math.max(1, Math.ceil(points.length / 6));

  const coords = points.map((point, index) => {
    const x = padLeft + (points.length === 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
    const y = padTop + (1 - (point.value - min) / span) * innerH;
    return { x, y, point };
  });
  const path = coords.map((spot, index) => `${index === 0 ? 'M' : 'L'}${spot.x.toFixed(1)} ${spot.y.toFixed(1)}`).join(' ');
  const ticks = [max, min + span / 2, min];

  return (
    <svg className="trend-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Daily prices for the last 7 days">
      {ticks.map((tick) => {
        const y = padTop + (1 - (tick - min) / span) * innerH;
        return (
          <g key={tick}>
            <line x1={padLeft} x2={width - padRight} y1={y} y2={y} stroke="var(--line)" strokeWidth="1" />
            <text x="0" y={y + 4} fill="var(--muted)" fontSize="11">{axisLabel(tick)}</text>
          </g>
        );
      })}
      <path d={path} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {coords.map((spot, index) => (
        <g key={spot.point.date}>
          <circle cx={spot.x} cy={spot.y} r="3.5" fill={stroke} />
          <title>{`${shortDate(spot.point.date)}: ${money(spot.point.value)}`}</title>
          {index % labelEvery === 0 || index === coords.length - 1 ? (
            <text x={spot.x} y={height - 8} fill="var(--muted)" fontSize="10" textAnchor="middle">{shortDate(spot.point.date)}</text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
