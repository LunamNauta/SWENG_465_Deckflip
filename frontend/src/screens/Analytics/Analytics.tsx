// Analytics screen: portfolio value from each saved card's price history, plus sales and top movers
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { formatMove, last7Days, shortDate, TrendLine } from '../../GlobalComponents/TrendChart';
import type { PortfolioTrend } from '../../types/market';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

const MOVERS = [
  { name: 'Black Lotus', set: 'Unlimited', price: '$22,400', change: '+18.4%' },
  { name: 'Luffy Manga', set: 'OP05', price: '$3,180', change: '+12.1%' },
  { name: 'Charizard ex', set: '151', price: '$184', change: '+7.8%' },
];

export function Analytics() {
  const [trends, setTrends] = useState<PortfolioTrend | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<PortfolioTrend>('/api/market/trends')
      .then((data) => {
        if (!cancelled) setTrends(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const points = useMemo(
    () => last7Days(trends?.portfolio.points ?? []),
    [trends]
  );
  const values = points.map((point) => point.value);
  const latest = points[points.length - 1];
  const first = points[0];
  const movedDown = values.length > 1 && values[values.length - 1]! < values[0]!;

  return (
    <>
      <PageHeader
        title="Portfolio analytics"
        subtitle="Market value, sales performance, and profit at a glance."
      />
      <div className="kpi-row">
        <article className="card kpi">
          <div className="kpi-label">Total active listings <img src="/assets/trend-up.svg" alt="" width={18} height={18} /></div>
          <strong>4</strong>
          <span className="pill pill-green"><img src="/assets/dot-green.svg" alt="" width={6} height={6} />+8.2% vs last month</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Sales volume <img src="/assets/trend-up-cyan.svg" alt="" width={18} height={18} /></div>
          <strong>$27,004</strong>
          <span className="pill pill-green"><img src="/assets/dot-green.svg" alt="" width={6} height={6} />+14.6% vs last month</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Card Appreciation <img src="/assets/trend-up.svg" alt="" width={18} height={18} /></div>
          <strong>$1,256</strong>
          <span className="pill pill-green"><img src="/assets/dot-green.svg" alt="" width={6} height={6} />+11.9% vs last month</span>
        </article>
      </div>
      <div className="split">
        <article className="card chart-card">
          <div className="chart-head">
            <div>
              <h2>Market value history</h2>
              <p>{latest ? `${money(latest.value)} total · last 7 days` : 'Each daily total for the last 7 days'}</p>
            </div>
          </div>
          {!loading && !error && values.length > 0 ? (
            <span className={movedDown ? 'trend-change down' : 'up'}>{formatMove(values)}</span>
          ) : null}
          {loading ? <p className="trend-empty">Loading portfolio history…</p> : null}
          {error ? <p className="trend-empty">{error}</p> : null}
          {!loading && !error ? (
            <TrendLine
              points={points.map((point) => ({ date: point.date, value: point.value }))}
              stroke="var(--cyan)"
              empty="Save a card to see each day's portfolio value for the last 7 days."
            />
          ) : null}
          <div className="legend">
            <span className="pill pill-cyan"><img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />Portfolio value</span>
            {first && latest ? (
              <span className="pill pill-amber"><img src="/assets/dot-amber.svg" alt="" width={6} height={6} />{shortDate(first.date)} – {shortDate(latest.date)}</span>
            ) : null}
          </div>
        </article>
        <aside className="card movers">
          <h2>Top movers</h2>
          {MOVERS.map((mover) => (
            <div className="mover" key={mover.name}>
              <h3>{mover.name}</h3>
              <p>{mover.set}</p>
              <div className="mover-top"><strong>{mover.price}</strong><span className="up">{mover.change}</span></div>
            </div>
          ))}
        </aside>
      </div>
    </>
  );
}
