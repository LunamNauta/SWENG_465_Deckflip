// Analytics screen: portfolio value, sales and top movers (placeholder data for now)
import { useState } from 'react';
import { PageHeader } from '../../GlobalComponents/PageHeader';

const RANGES = ['1W', '1M', '6M', '1Y'] as const;

const MOVERS = [
  { name: 'Black Lotus', set: 'Unlimited', price: '$22,400', change: '+18.4%' },
  { name: 'Luffy Manga', set: 'OP05', price: '$3,180', change: '+12.1%' },
  { name: 'Charizard ex', set: '151', price: '$184', change: '+7.8%' },
];

export function Analytics() {
  const [range, setRange] = useState<(typeof RANGES)[number]>('6M');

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
              <p>$146,820 total portfolio value</p>
            </div>
            <div className="ranges" role="group" aria-label="Range">
              {RANGES.map((item) => (
                <button
                  key={item}
                  className={item === range ? 'range is-active' : 'range'}
                  type="button"
                  onClick={() => setRange(item)}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>
          <div className="chart">
            <div className="chart-line l1"><img src="/assets/grid-line.svg" alt="" width={860} height={1} /></div>
            <div className="chart-line l2"><img src="/assets/grid-line.svg" alt="" width={860} height={1} /></div>
            <div className="chart-line l3"><img src="/assets/grid-line.svg" alt="" width={860} height={1} /></div>
            <img src="/assets/value-trend.svg" alt="" width={32} height={32} hidden />
            <img className="chart-point" src="/assets/current-point.svg" alt="" width={12} height={12} />
            <span className="chart-label l1">$150K</span>
            <span className="chart-label l2">$125K</span>
            <span className="chart-label l3">$100K</span>
          </div>
          <div className="legend">
            <span className="pill pill-cyan"><img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />Portfolio value</span>
            <span className="pill pill-amber"><img src="/assets/dot-amber.svg" alt="" width={6} height={6} />Latest value</span>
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
