// Analytics screen: portfolio value from each saved card's price history, plus sales and top movers
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import { formatChange, last7Days, percentChange, shortDate, TrendLine } from '../../components/TrendChart';
import type { PortfolioTrend } from '../../types/market';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

interface AnalyticsSummary {
  activeListings: number;
  salesVolume: number;
}

export function Analytics() {
  const [trends, setTrends] = useState<PortfolioTrend | null>(null);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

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
    apiRequest<AnalyticsSummary>('/api/analytics/summary')
      .then((data) => {
        if (!cancelled) setSummary(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setSummaryError(errorMessage(err));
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
  const appreciation = values.length > 1 ? values[values.length - 1]! - values[0]! : 0;
  const appreciationChange = percentChange(values);
  const appreciationUp = appreciationChange != null && appreciationChange > 0;

  return (
    <>
      <PageHeader
        title="Portfolio analytics"
        subtitle="Market value, sales performance, and profit at a glance."
      />
      {/* Four smaller tiles in one row. Portfolio value leads: it's the key number, and it used to be only inside the chart */}
      <div className="kpi-row kpi-compact">
        <article className="card kpi">
          <div className="kpi-label">Portfolio value</div>
          <strong>{loading ? '—' : money(latest?.value ?? 0)}</strong>
          <span className="pill pill-cyan">
            {loading ? 'Loading price history…' : latest ? `Market value on ${shortDate(latest.date)}` : 'No price history yet'}
          </span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Card Appreciation {appreciationUp ? <img src="/assets/trend-up.svg" alt="" width={18} height={18} /> : null}</div>
          <strong>{loading ? '—' : money(appreciation)}</strong>
          <span className={appreciationChange == null ? 'pill pill-amber' : appreciationChange < 0 ? 'pill pill-rose' : 'pill pill-green'}>
            {loading ? 'Loading price history…' : `${formatChange(appreciationChange)} vs 7 days ago`}
          </span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Total active listings</div>
          <strong>{summary ? summary.activeListings : '—'}</strong>
          <span className="pill pill-cyan">{summaryError ?? (summary ? 'Published cards' : 'Loading…')}</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Sales volume</div>
          <strong>{summary ? money(summary.salesVolume) : '—'}</strong>
          <span className="pill pill-cyan">
            {summaryError ?? (summary == null ? 'Loading…' : summary.salesVolume > 0 ? 'Completed payouts' : 'No completed sales')}
          </span>
        </article>
      </div>
      <div className="split">
        {/* The value and 7-day change are in the tiles now, so the chart is just the chart */}
        <article className="card chart-card analytics-chart">
          <div className="chart-head">
            <div>
              <h2>Market value history</h2>
              <p>Total market value of your saved cards, each day for the last 7 days</p>
            </div>
          </div>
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
          {loading ? <p className="trend-empty">Loading saved cards…</p> : null}
          {error ? <p className="trend-empty">{error}</p> : null}
          {!loading && !error && (trends?.movers?.length ?? 0) === 0 ? (
            <p className="trend-empty">Save a card with price history to see which prices moved the most.</p>
          ) : null}
          {!loading && !error ? trends?.movers?.map((mover) => (
            <div className="mover" key={mover.id}>
              <h3>{mover.name}</h3>
              <p>{mover.setName}</p>
              <div className="mover-top">
                <strong>{money(mover.price)}</strong>
                <span className={mover.change < 0 ? 'down' : 'up'}>{formatChange(mover.change)}</span>
              </div>
            </div>
          )) : null}
        </aside>
      </div>
    </>
  );
}
