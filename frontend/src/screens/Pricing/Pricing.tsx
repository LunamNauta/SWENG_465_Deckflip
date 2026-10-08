// Pricing screen: TCGplayer's market price for the card from Editor, plus fees and margins per marketplace
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { money } from '../../util/formatHelpers';
import type { DraftInput, Game } from '../../types/drafts';
import type { MarketData } from '../../types/market';
import { useUi } from '../../GlobalComponents/UiContext';
import { apiRequest } from '../../api/apiHelper';
import { errorMessage } from '../../util/errorHelpers';

//----------
// Constants
//----------

// The game names we expect
const GAME_SLUGS: Record<Game, string> = {
  Pokemon: 'pokemon',
  Magic: 'magic',
};

const MARKETS = [
  { name: 'eBay', structure: '13.25% + $0.30', fee: (price: number) => price * 0.1325 + 0.3 },
  // Simple placeholder for now. TCGplayer's real fees (Feb 2026) are 10.75% commission + 2.5% + $0.30 payment processing:
  // https://help.tcgplayer.com/hc/en-us/articles/201357836-Fees
  { name: 'TCGplayer', structure: '5.00% flat fee', fee: (price: number) => price * 0.05 },
  { name: 'CardMarket', structure: '5.00% flat fee', fee: (price: number) => price * 0.05 },
  { name: 'Depop', structure: '10.00% flat fee', fee: (price: number) => price * 0.1 },
];

// HARDCODED, this should go as we get market data 
const SALES = [
  { market: 'eBay', detail: 'PSA 10 • 2 hours ago', price: '$124.50' },
  { market: 'TCGplayer', detail: 'PSA 10 • 5 hours ago', price: '$119.00' },
  { market: 'CardMarket', detail: 'BGS 9.5 • 1 day ago', price: '$115.00' },
  { market: 'eBay', detail: 'Raw NM • 3 days ago', price: '$85.00' },
];

//-----------------
// Helper functions
//-----------------

// The card Editor sent with navigate('/pricing', { state: { card } }), or null if there isn't one
function readCard(state: unknown): Pick<DraftInput, 'game' | 'cardName'> | null {
  if (typeof state !== 'object' || state === null || !('card' in state)) return null;

  const card: unknown = state.card;
  if (typeof card !== 'object' || card === null || !('game' in card) || !('cardName' in card)) return null;

  const { game, cardName } = card;
  if ((game !== 'Pokemon' && game !== 'Magic') || typeof cardName !== 'string') return null;

  return { game, cardName };
}

//-------
// Screen
//-------

export function Pricing() {
  const location = useLocation();
  const navigate = useNavigate();
  // Only re-read when the history entry changes, so the fetch below doesn't rerun on every render
  const pricingCard = useMemo(() => readCard(location.state), [location.state]);
  const { toast } = useUi();
  const [listPrice, setListPrice] = useState('120.00');
  const [cogs, setCogs] = useState('0');
  const [market, setMarket] = useState<MarketData | null>(null);

  // Get the card's TCGplayer price when the page opens with a card from Editor.
  // Each call uses 1 of TCGAPI's 100 daily requests
  useEffect(() => {
    // Clear the last card's data so it never shows next to a different card
    setMarket(null);
    if (!pricingCard || !pricingCard.cardName.trim()) return;

    let cancelled = false;

    // Builds marketplace=tcgplayer&card_name=...&game_name=... with special characters escaped
    const params = new URLSearchParams({
      marketplace: 'tcgplayer',
      card_name: pricingCard.cardName.trim(),
      game_name: GAME_SLUGS[pricingCard.game],
    });

    apiRequest<MarketData>(`/api/market/data?${params}`)
      .then((data) => {
        if (!cancelled) setMarket(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) toast(`Could not get the TCGplayer price: ${errorMessage(err)}`);
      });

    // If a different card is sent before this request finishes, ignore this one's result
    return () => {
      cancelled = true;
    };
  }, [pricingCard, toast]);

  // TCGplayer's real market price for this card, or null until it loads
  const tcgplayerPrice = market?.marketPrice ?? null;

  const rows = useMemo(() => {
    const typedPrice = Number(listPrice) || 0;
    const cost = Number(cogs) || 0;
    return MARKETS.map((row) => {
      // The TCGplayer row uses the real market price once it loads. The others use the typed listing price
      const usesMarketPrice = row.name === 'TCGplayer' && tcgplayerPrice !== null;
      const price = usesMarketPrice ? tcgplayerPrice : typedPrice;
      const fee = row.fee(price);
      const net = price - fee; // Shipping is left out for now
      const margin = price === 0 ? 0 : ((net - cost) / price) * 100;
      return { ...row, price, usesMarketPrice, fee, net, margin };
    });
  }, [listPrice, cogs, tcgplayerPrice]);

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
          <div className="row-2">
            <label className="field">YOUR LISTING PRICE ($)
              <input inputMode="decimal" value={listPrice} onChange={(event) => setListPrice(event.target.value)} />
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
                <div>
                  <strong>{row.name}</strong>
                  {row.usesMarketPrice ? <p className="cell-sub">Market price {money(row.price)}</p> : null}
                </div>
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
            <button className="btn btn-primary btn-lg" type="button" onClick={() => navigate('/publisher')}>Proceed to Publishing</button>
          </div>
        </section>
      </div>
    </>
  );
}
