// Pricing screen: TCGplayer and eBay market prices for the card from Editor, plus fees and margins per marketplace
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { money } from '../../util/formatHelpers';
import type { DraftInput, Game } from '../../types/drafts';
import type { MarketData, PriceRecommendation } from '../../types/market';
import { useUi } from '../../components/UiContext';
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
  { name: 'CardMarket', structure: '-', fee: (price: number) => price * 0.0 },
  { name: 'Depop', structure: '10.00% flat fee', fee: (price: number) => price * 0.1 },
];

// MOCK DATA: made-up recent sales. Replace with real sales once the backend returns them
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
function readCard(state: unknown): Pick<DraftInput, 'game' | 'cardName' | 'setName' | 'cardNumber' | 'printing' | 'tcgplayerId' | 'cardsightId'> | null {
  if (typeof state !== 'object' || state === null || !('card' in state)) return null;

  const card: unknown = state.card;
  if (typeof card !== 'object' || card === null || !('game' in card) || !('cardName' in card)) return null;

  const { game, cardName } = card;
  if ((game !== 'Pokemon' && game !== 'Magic') || typeof cardName !== 'string') return null;

  const setName = 'setName' in card && typeof card.setName === 'string' ? card.setName : '';
  const cardNumber = 'cardNumber' in card && typeof card.cardNumber === 'string' ? card.cardNumber : '';
  const printing = 'printing' in card && typeof card.printing === 'string' ? card.printing : 'Normal';
  const cardsightId = 'cardsightId' in card && typeof card.cardsightId === 'string' ? card.cardsightId : null;

  // Editor only opens Pricing once an exact card is picked, and TCGplayer prices need that card's id
  const tcgplayerId = 'tcgplayerId' in card && typeof card.tcgplayerId === 'number' ? card.tcgplayerId : null;
  if (tcgplayerId === null) return null;

  return { game, cardName, setName, cardNumber, printing, tcgplayerId, cardsightId };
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
  const [recommended, setRecommended] = useState<number | null>(null);
  const [cogs, setCogs] = useState('0');
  const [tcgplayer, setTcgplayer] = useState<MarketData | null>(null);
  const [ebay, setEbay] = useState<MarketData | null>(null);

  // Ask TCGplayer and eBay together when the page opens with a card from Editor.
  // The TCGplayer call uses 1 of TCGAPI's 100 daily requests
  useEffect(() => {
    // Clear the last card's data so it never shows next to a different card
    setTcgplayer(null);
    setEbay(null);
    setRecommended(null);

    if (!pricingCard || !pricingCard.cardName.trim()) return;

    let cancelled = false;
    const gameName = GAME_SLUGS[pricingCard.game];
    const cardName = pricingCard.cardName.trim();

    const tcgParams = new URLSearchParams({
      marketplace: 'tcgplayer',
      tcgplayer_id: String(pricingCard.tcgplayerId),
      printing: pricingCard.printing,
    });

    let roughPrice = 0;
    Promise.allSettled([
      apiRequest<MarketData>(`/api/market/data?${tcgParams}`),
    ]).then(([tcgResult]) => {
      if (cancelled) return;
      if (tcgResult.status === 'fulfilled') {
        setTcgplayer(tcgResult.value);
        roughPrice = tcgResult.value.marketPrice || 0;
      }
      else toast(`Could not get the TCGplayer price: ${errorMessage(tcgResult.reason)}`);
    });

    // eBay prices come from CardSight. A scanned card's id skips the search; otherwise set and number pick the printing.
    // The backend saves the result for a day, so reopening this page doesn't use more CardSight requests
    const ebayParams = new URLSearchParams({
      marketplace: 'ebay',
      card_name: cardName,
      game_name: gameName,
      set_name: pricingCard.setName.trim(),
      card_number: pricingCard.cardNumber.trim(),
      roughPrice: roughPrice.toString()
    });
    if (pricingCard.cardsightId) ebayParams.set('cardsight_id', pricingCard.cardsightId);

    // All params each marketplace needs in one request
    const params = new URLSearchParams({
    tcgplayer_id: String(pricingCard.tcgplayerId),
    printing: pricingCard.printing,
    card_name: cardName,
    game_name: gameName,
    set_name: pricingCard.setName.trim(),
    card_number: pricingCard.cardNumber.trim(),
    });
    if (pricingCard.cardsightId) params.set('cardsight_id', pricingCard.cardsightId);

    apiRequest<PriceRecommendation>(`/api/market/recommend?${params}`)
      .then((result) => {
        if (cancelled) return;
        setTcgplayer(result.tcgplayer);
        setEbay(result.ebay);
        setRecommended(result.price);
        setListPrice(result.price.toFixed(2));   // start the fee calculator at the recommended price
      })
      .catch((err) => {
        if (!cancelled) toast(`Could not get a recommended price: ${errorMessage(err)}`);
      });

    // If a different card is sent before these requests finish, ignore their results
    return () => {
      cancelled = true;
    };
  }, [pricingCard, toast]);

  const rows = useMemo(() => {
    const typedPrice = Number(listPrice) || 0;
    const cost = Number(cogs) || 0;
    const livePrice = (name: string): number | null => {
      if (name === 'TCGplayer') return tcgplayer?.marketPrice ?? null;
      if (name === 'eBay') return ebay?.marketPrice ?? null;
      return null;
    };
    return MARKETS.map((row) => {
      // TCGplayer and eBay use their live price once it loads. The others use the typed listing price
      const quoted = livePrice(row.name);
      const usesMarketPrice = quoted !== null;
      const price = quoted ?? typedPrice;
      const fee = row.fee(price);
      const net = price - fee; // Shipping is left out for now
      const margin = price === 0 ? 0 : ((net - cost) / price) * 100;
      return { ...row, price, usesMarketPrice, fee, net, margin };
    });
  }, [listPrice, cogs, tcgplayer, ebay]);

  const best = rows.reduce((top, row) => (row.margin > top.margin ? row : top));
  const ranked = [...rows].sort((a, b) => b.margin - a.margin);

  return (
    <>
      <PageHeader
        title="Pricing & Fee Calculator"
        subtitle="Determine optimal pricing using live trading data and evaluate real-time payout structures."
      />
      <div className="calc">
        {/* MOCK DATA: this whole panel (card, recommended price, sales) is hardcoded, not the card from Editor */}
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
            <strong>{recommended === null ? '—' : money(recommended)}</strong>
            <p>Average of this card's recent TCGplayer and eBay sold prices.</p>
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
