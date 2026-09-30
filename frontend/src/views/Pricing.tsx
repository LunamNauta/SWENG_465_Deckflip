import { useMemo, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { money } from '../types';
import { useWorkspace } from '../workspace';

const MARKETS = [
  { name: 'eBay', structure: '13.25% + $0.30', fee: (price: number) => price * 0.1325 + 0.3 },
  { name: 'TCGplayer', structure: '10.25% + $2.50', fee: (price: number) => price * 0.1025 + 2.5 },
  { name: 'CardMarket', structure: '5.00% flat fee', fee: (price: number) => price * 0.05 },
  { name: 'Depop', structure: '10.00% flat fee', fee: (price: number) => price * 0.1 },
];

const SALES = [
  { market: 'eBay', detail: 'PSA 10 • 2 hours ago', price: '$124.50' },
  { market: 'TCGplayer', detail: 'PSA 10 • 5 hours ago', price: '$119.00' },
  { market: 'CardMarket', detail: 'BGS 9.5 • 1 day ago', price: '$115.00' },
  { market: 'eBay', detail: 'Raw NM • 3 days ago', price: '$85.00' },
];

export function Pricing() {
  const { open } = useWorkspace();
  const [listPrice, setListPrice] = useState('120.00');
  const [shipping, setShipping] = useState('4.99');
  const [cogs, setCogs] = useState('45.00');

  const rows = useMemo(() => {
    const price = Number(listPrice) || 0;
    const ship = Number(shipping) || 0;
    const cost = Number(cogs) || 0;
    return MARKETS.map((market) => {
      const fee = market.fee(price);
      const net = price + ship - fee;
      const margin = price === 0 ? 0 : ((net - cost) / price) * 100;
      return { ...market, fee, net, margin };
    });
  }, [listPrice, shipping, cogs]);

  const best = rows.reduce((top, row) => (row.margin > top.margin ? row : top));
  const ranked = [...rows].sort((a, b) => b.margin - a.margin);

  return (
    <>
      <PageHeader
        title="Pricing & Fee Calculator"
        subtitle="Determine optimal pricing using live trading data and evaluate real-time payout structures."
      />
      <div className="calc">
        <section className="panel">
          <div className="feed-head">
            <h2>Market pricing live feed</h2>
            <span className="pill pill-green">Active PSA 10</span>
          </div>
          <div className="identity">
            <img src="/assets/tcg-icon.svg" alt="" width={32} height={32} />
            <div><strong>Monkey.D.Luffy ST-21</strong><span>One Piece Card Game</span></div>
          </div>
          <div className="recommend">
            <span>RECOMMENDED LIST PRICE</span>
            <strong>$120.00</strong>
            <p>Calculated based on recent NM grade 10 transactions across connected channels.</p>
          </div>
          <h2 style={{ fontSize: 13 }}>Recent Marketplace Sales</h2>
          {SALES.map((sale) => (
            <div className="sale" key={`${sale.market}-${sale.detail}`}>
              <div><strong>{sale.market}</strong><p>{sale.detail}</p></div>
              <strong>{sale.price}</strong>
            </div>
          ))}
        </section>
        <section className="panel">
          <h2 className="lg">Multi-Platform Fee Calculator</h2>
          <div className="row-2" style={{ gridTemplateColumns: '1fr 1fr 1fr' }}>
            <label className="field">YOUR LISTING PRICE ($)
              <input inputMode="decimal" value={listPrice} onChange={(event) => setListPrice(event.target.value)} />
            </label>
            <label className="field">SHIPPING CHARGE ($)
              <input inputMode="decimal" value={shipping} onChange={(event) => setShipping(event.target.value)} />
            </label>
            <label className="field">ACQUISITION COST (COGS)
              <input inputMode="decimal" value={cogs} onChange={(event) => setCogs(event.target.value)} />
            </label>
          </div>
          <div className="fee-table">
            <div className="table-head fee-grid">
              <span>MARKETPLACE</span><span>FEE STRUCTURE</span><span className="right">EST. FEES</span><span className="right">NET PAYOUT</span><span className="right">NET MARGIN</span>
            </div>
            {rows.map((row) => (
              <div className="table-row fee-grid" key={row.name}>
                <strong>{row.name}</strong>
                <span style={{ color: 'var(--muted)' }}>{row.structure}</span>
                <span className="fee right">{money(row.fee)}</span>
                <strong className="right">{money(row.net)}</strong>
                <span className={row.name === best.name ? 'margin best right' : 'margin right'}>{row.margin.toFixed(1)}%</span>
              </div>
            ))}
          </div>
          <h2 style={{ fontSize: 13 }}>Relative Margin Performance Comparison</h2>
          <div className="bars">
            {ranked.map((row) => (
              <div className="bar" key={row.name}>
                <span>{row.name}</span>
                <div className="bar-track">
                  <span className={row.name === best.name ? 'best' : undefined} style={{ width: `${Math.max(0, Math.min(100, row.margin))}%` }} />
                </div>
                <b>{Math.round(row.margin)}%</b>
              </div>
            ))}
          </div>
          <div className="push-end">
            <button className="btn btn-primary btn-lg" type="button" onClick={() => open('publisher')}>Proceed to Publishing</button>
          </div>
        </section>
      </div>
    </>
  );
}
