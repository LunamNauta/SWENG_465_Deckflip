// Analytics screen: portfolio value from each saved card's price history, plus sales and top movers
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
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
        subtitle="Your cards' market value, active listings, and sales at a glance."
      />
      {/* Four smaller tiles in one row. Portfolio value leads: it's the key number, and it used to be only inside the chart */}
      <div className="kpi-row kpi-compact">
        <article className="card kpi" style={{ '--i': 0 } as React.CSSProperties}>
          <div className="kpi-label"><span>Portfolio value</span><span className="kpi-icon tone-cyan"><Icon name="chart" size={16} /></span></div>
          {loading ? <Skeleton width={110} height={26} /> : <strong>{money(latest?.value ?? 0)}</strong>}
          <span className="pill pill-cyan">
            {loading ? 'Loading price history…' : latest ? `Market value on ${shortDate(latest.date)}` : 'No price history yet'}
          </span>
        </article>
        <article className="card kpi" style={{ '--i': 1 } as React.CSSProperties}>
          <div className="kpi-label"><span>Card appreciation</span><span className="kpi-icon tone-green"><Icon name="trend-up" size={16} /></span></div>
          {loading ? <Skeleton width={90} height={26} /> : <strong>{money(appreciation)}</strong>}
          <span className={appreciationChange == null ? 'pill pill-amber' : appreciationChange < 0 ? 'pill pill-rose' : 'pill pill-green'}>
            {loading ? 'Loading price history…' : `${formatChange(appreciationChange)} vs 7 days ago`}
          </span>
        </article>
        <article className="card kpi" style={{ '--i': 2 } as React.CSSProperties}>
          <div className="kpi-label"><span>Total active listings</span><span className="kpi-icon tone-purple"><Icon name="tag" size={16} /></span></div>
          {summary ? <strong>{summary.activeListings}</strong> : summaryError ? <strong>—</strong> : <Skeleton width={50} height={26} />}
          <span className="pill pill-cyan">{summaryError ?? (summary ? 'Published cards' : 'Loading…')}</span>
        </article>
        <article className="card kpi" style={{ '--i': 3 } as React.CSSProperties}>
          <div className="kpi-label"><span>Sales volume</span><span className="kpi-icon tone-cyan"><Icon name="truck" size={16} /></span></div>
          {summary ? <strong>{money(summary.salesVolume)}</strong> : summaryError ? <strong>—</strong> : <Skeleton width={80} height={26} />}
          <span className="pill pill-cyan">
            {summaryError ?? (summary == null ? 'Loading…' : summary.salesVolume > 0 ? 'Cards marked sold' : 'No sales yet')}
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
          {loading ? <Skeleton width="100%" height={240} /> : null}
          {error ? <Notice tone="error" title="Could not load portfolio history">{error}</Notice> : null}
          {!loading && !error ? (
            <TrendLine
              points={points.map((point) => ({ date: point.date, value: point.value }))}
              stroke="var(--cyan)"
              empty="Save a card to see each day's portfolio value for the last 7 days."
            />
          ) : null}
          <div className="legend">
            <span className="pill pill-cyan"><span className="pill-dot" />Portfolio value</span>
            {first && latest ? (
              <span className="pill pill-amber"><span className="pill-dot" />{shortDate(first.date)} – {shortDate(latest.date)}</span>
            ) : null}
          </div>
        </article>
        <aside className="card movers">
          <h2>Top movers</h2>
          {loading ? (
            <div className="skeleton-lines">
              <Skeleton width="70%" /><Skeleton width="45%" height={11} /><Skeleton width="70%" /><Skeleton width="45%" height={11} />
            </div>
          ) : null}
          {error ? <p className="trend-empty">{error}</p> : null}
          {!loading && !error && (trends?.movers?.length ?? 0) === 0 ? (
            <EmptyState icon="trend-up" title="No movers yet">
              Save a card with price history to see which prices moved the most.
            </EmptyState>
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
