// Pricing screen: TCGplayer and eBay market prices for the card from Editor, plus fees and margins per marketplace
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { money } from '../../util/formatHelpers';
import { MARKETPLACES } from '../../util/marketplaces';
import type { EbayMiss, MarketData } from '../../types/market';
import { useUi } from '../../components/UiContext';
import { getPriceRecommendation } from '../../api/marketApi';
import { errorMessage } from '../../util/errorHelpers';
import { largeImage } from '../../util/cardImage';
import type { PricingCard, PublishState} from '../../types/publisher';

const GAME_LABEL: Record<PricingCard['game'], string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

// One row in the market prices panel: a price from one marketplace, and what it measures
interface PriceSource {
  market: string;
  detail: string;
  price: number | null;
  missing?: string; // Why there's no price, shown in place of detail
}

//-----------------
// Helper functions
//-----------------

// The card Editor sent with navigate('/pricing', { state: { card } }), or null if there isn't one
function readCard(state: unknown): PricingCard | null {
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
  // Why eBay has no price, from the backend. null when it has one, or before prices load
  const [ebayMiss, setEbayMiss] = useState<EbayMiss | null>(null);
  // True while prices load, so Publisher is never opened with prices that haven't arrived yet
  const [loading, setLoading] = useState(false);

  // Get TCGplayer's and eBay's prices and the recommended price in one request when the page opens with a card from Editor.
  // The backend saves each marketplace's result for a day, so reopening this page doesn't use more API requests
  useEffect(() => {
    // Clear the last card's data so it never shows next to a different card
    setTcgplayer(null);
    setEbay(null);
    setEbayMiss(null);
    setRecommended(null);

    if (!pricingCard || !pricingCard.cardName.trim()) return;

    let cancelled = false;

    setLoading(true);
    getPriceRecommendation(pricingCard)
      .then((result) => {
        if (cancelled) return;
        setTcgplayer(result.tcgplayer);
        setEbay(result.ebay);
        setEbayMiss(result.ebayMiss ?? null);
        setRecommended(result.price);
        setListPrice(result.price.toFixed(2));   // start the fee calculator at the recommended price
      })
      .catch((err) => {
        if (!cancelled) toast(`Could not get a recommended price: ${errorMessage(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // If a different card is sent before these requests finish, ignore their results
    return () => {
      cancelled = true;
    };
  }, [pricingCard, toast]);

  // Everything Publisher needs, so it can rank marketplaces without asking the backend again
  function goToPublisher() {
    if (!pricingCard) return;

    const typed = Number(listPrice);
    const publish: PublishState = {
      card: pricingCard,
      tcgplayer,
      ebay,
      ebayMiss,
      recommendedPrice: recommended,
      listPrice: Number.isFinite(typed) && typed > 0 ? typed : null,
    };
    navigate('/publisher', { state: { publish } });
  }

  /*
  function backToEditor() {
    navigate('/editor')
  }
  */

  const rows = useMemo(() => {
    const typedPrice = Number(listPrice) || 0;
    const cost = Number(cogs) || 0;
    const livePrice = (name: string): number | null => {
      if (name === 'TCGplayer') return tcgplayer?.marketPrice ?? null;
      if (name === 'eBay') return ebay?.marketPrice ?? null;
      return null;
    };
    return MARKETPLACES.map((row) => {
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

  // The real prices behind the recommendation, from the same request that loaded the fee table
  const sources: PriceSource[] = [
    { market: 'TCGplayer', detail: 'Market price · recent sales', price: tcgplayer?.marketPrice ?? null },
    {
      market: 'TCGplayer',
      detail: tcgplayer?.listingsCount != null ? `Lowest of ${tcgplayer.listingsCount} listings` : 'Lowest listing',
      price: tcgplayer?.lowPrice ?? null,
    },
    { market: 'TCGplayer', detail: 'Median listing', price: tcgplayer?.medianPrice ?? null },
    { market: 'eBay', detail: 'Median of recent auction sales', price: ebay?.marketPrice ?? null, missing: ebayMiss?.message },
  ];

  // How the backend worked out the recommended price (recomended_price): the average of both market prices, or whichever exists
  const hasTcg = tcgplayer?.marketPrice != null;
  const hasEbay = ebay?.marketPrice != null;
  const recommendNote =
    hasTcg && hasEbay ? "Average of the TCGplayer market price and eBay's recent auction sales."
    : hasTcg ? "TCGplayer market price. eBay had no price for this card, so it isn't included."
    : hasEbay ? "eBay's recent auction sales. TCGplayer had no price for this card."
    : loading ? 'Getting prices…' : 'No market prices for this card yet.';

  return (
    <>
      <PageHeader
        title="Pricing & Fee Calculator"
        subtitle="Determine optimal pricing using live trading data and evaluate real-time payout structures."
      />
      <div className="calc">
        {/* The card from the Editor and its real market prices. This panel used to be a made-up One Piece card and sales */}
        <section className="panel">
          <div className="feed-head">
            <h2>Market prices</h2>
          </div>
          {pricingCard ? (
            <>
              {/* The card large at the top, with its details beside it, so it's clear which card is being priced */}
              <div className="pricing-card">
                <img
                  className="pricing-card-art"
                  src={tcgplayer?.card.imageUrl ? largeImage(tcgplayer.card.imageUrl) : '/assets/tcg-icon.svg'}
                  alt={`${pricingCard.cardName} card`}
                />
                <div className="pricing-card-info">
                  <strong>{pricingCard.cardName}</strong>
                  <span>{GAME_LABEL[pricingCard.game]}</span>
                  <span>{pricingCard.setName}</span>
                  {pricingCard.cardNumber ? <span>#{pricingCard.cardNumber}</span> : null}
                  {tcgplayer?.card.rarity ? <span>{tcgplayer.card.rarity}</span> : null}
                  <span className="pill pill-cyan">{pricingCard.printing}</span>
                </div>
              </div>
              <div className="recommend">
                <span>RECOMMENDED LIST PRICE</span>
                <strong>{recommended === null ? '—' : money(recommended)}</strong>
                <p>{recommendNote}</p>
              </div>
              <h2 style={{ fontSize: 13 }}>Where the prices come from</h2>
              {sources.map((source) => (
                <div className="sale" key={`${source.market}-${source.detail}`}>
                  <div>
                    <strong>{source.market}</strong>
                    <p>{source.price === null && source.missing ? source.missing : source.detail}</p>
                  </div>
                  <strong>{source.price !== null ? money(source.price) : loading ? '…' : '—'}</strong>
                </div>
              ))}
            </>
          ) : (
            // Opened from the sidebar: there's no card to price
            <>
              <p className="trend-empty">No card selected. Pick a card in the Editor, then choose Proceed to Pricing.</p>
              <button className="btn btn-primary" type="button" onClick={() => navigate('/editor')}>Go to Editor</button>
            </>
          )}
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
                  {/* No eBay price: say why, instead of quietly using the typed price */}
                  {row.name === 'eBay' && !row.usesMarketPrice && ebayMiss ? <p className="market-warning">{ebayMiss.message}</p> : null}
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
            <button className="btn btn-danger btn-lg" type="button" disabled={!pricingCard || loading} style={{ marginRight: '10px'}} onClick={() => navigate('/editor', { state: { pricingCard }})}>Go Back</button>
            <button className="btn btn-primary btn-lg" type="button" disabled={!pricingCard || loading} onClick={goToPublisher}>{loading ? 'Loading prices…' : 'Proceed to Publishing'}</button>
          </div>
        </section>
      </div>
    </>
  );
}
