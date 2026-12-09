// Pricing screen: TCGplayer and eBay market prices for the card from Editor, plus fees and margins per marketplace
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { money } from '../../util/formatHelpers';
import { MARKETPLACES } from '../../util/marketplaces';
import type { EbayMiss, MarketData } from '../../types/market';
import { useUi } from '../../components/UiContext';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { getPriceRecommendation } from '../../api/marketApi';
import { errorMessage } from '../../util/errorHelpers';
import { largeImage } from '../../util/cardImage';
import type { PricingCard, PublishState} from '../../types/publisher';

const GAME_LABEL: Record<PricingCard['game'], string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

// The fee table only shows marketplaces with real prices and checked fees. CardMarket and Depop are placeholders in
// util/marketplaces.ts, and CardMarket's $0 fee made it look like the best place to sell
const FEE_TABLE = MARKETPLACES.filter((row) => row.name === 'eBay' || row.name === 'TCGplayer');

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
  const [listPrice, setListPrice] = useState('');
  const [recommended, setRecommended] = useState<number | null>(null);
  const [cogs, setCogs] = useState('0');
  const [tcgplayer, setTcgplayer] = useState<MarketData | null>(null);
  const [ebay, setEbay] = useState<MarketData | null>(null);
  // Why eBay has no price, from the backend. null when it has one, or before prices load
  const [ebayMiss, setEbayMiss] = useState<EbayMiss | null>(null);
  // True while prices load, so Publisher is never opened with prices that haven't arrived yet
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  // Get TCGplayer's and eBay's prices and the recommended price in one request when the page opens with a card from Editor.
  // The backend saves each marketplace's result for a day, so reopening this page doesn't use more API requests
  useEffect(() => {
    // Clear the last card's data so it never shows next to a different card
    setTcgplayer(null);
    setEbay(null);
    setEbayMiss(null);
    setRecommended(null);
    setLoadError(null);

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
        if (cancelled) return;
        setLoadError(errorMessage(err));
        toast(`Could not get a recommended price: ${errorMessage(err)}`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // If a different card is sent before these requests finish, ignore their results
    return () => {
      cancelled = true;
    };
  }, [pricingCard, toast, attempt]);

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
    return FEE_TABLE.map((row) => {
      // Each uses its live price once it loads, or the typed listing price when there's no live price
      const quoted = livePrice(row.name);
      const usesMarketPrice = quoted !== null;
      const price = quoted ?? typedPrice;
      const fee = row.fee(price);
      const net = price - fee; // Shipping is left out for now
      const margin = price === 0 ? 0 : ((net - cost) / price) * 100;
      return { ...row, price, usesMarketPrice, fee, net, margin };
    });
  }, [listPrice, cogs, tcgplayer, ebay]);

  const typedPrice = Number(listPrice);
  const priceInvalid = listPrice.trim() !== '' && (!Number.isFinite(typedPrice) || typedPrice <= 0);
  const costInvalid = cogs.trim() !== '' && (!Number.isFinite(Number(cogs)) || Number(cogs) < 0);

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
        title="Pricing & fee calculator"
        subtitle="Determine optimal pricing using live trading data and evaluate real-time payout structures."
      />
      <div className="calc">
        {/* The card from the Editor and its real market prices */}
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
              {loadError ? (
                <Notice
                  tone="error"
                  title="Could not get prices"
                  action={<button className="btn btn-sm" type="button" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
                >
                  {loadError}
                </Notice>
              ) : null}
              <div className="recommend">
                <div style={{ display: 'flex', alignItems: 'center', width: '100%' }}>
                <span>Recommended list price</span> 
                {(recommended !== null && recommended < 2) ? (<span className="pill pill-rose" style={{ marginLeft: 'auto' }}> <Icon name="alert" size={12} />Not worth selling</span>) : null }
              </div>
                {loading ? <Skeleton width={140} height={36} /> : <strong>{recommended === null ? '—' : money(recommended)}</strong>}
                <p>{recommendNote}</p>
                {recommended !== null && Number(listPrice) !== recommended ? (
                  <button className="btn btn-sm" type="button" onClick={() => setListPrice(recommended.toFixed(2))}>
                    Use this price
                  </button>
                ) : null}
              </div>
              <h3 className="panel-sub">Where the prices come from</h3>
              <div className="sale-list">
                {sources.map((source) => (
                  <div className="sale" key={`${source.market}-${source.detail}`}>
                    <div>
                      <strong>{source.market}</strong>
                      <p>{source.price === null && source.missing ? source.missing : source.detail}</p>
                    </div>
                    {loading ? <Skeleton width={56} height={16} /> : <strong>{source.price !== null ? money(source.price) : '—'}</strong>}
                  </div>
                ))}
              </div>
            </>
          ) : (
            // Opened from the sidebar: there's no card to price
            <EmptyState
              icon="tag"
              title="No card selected"
              action={<button className="btn btn-primary" type="button" onClick={() => navigate('/editor')}>Go to Editor</button>}
            >
              Pick a card in the Editor, then choose Proceed to pricing.
            </EmptyState>
          )}
        </section>
        <section className="panel">
          <h2 className="lg">Multi-platform fee calculator</h2>
          <div className="row-2">
            <div className="field">
              <label htmlFor="list-price">Your listing price ($)</label>
              <input
                id="list-price"
                inputMode="decimal"
                placeholder="0.00"
                value={listPrice}
                aria-invalid={priceInvalid}
                aria-describedby={priceInvalid ? 'list-price-error' : undefined}
                onChange={(event) => setListPrice(event.target.value)}
              />
              {priceInvalid ? <span className="field-error" id="list-price-error">Enter a price above $0.</span> : null}
            </div>
            <div className="field">
              <label htmlFor="cogs">Acquisition cost (COGS)</label>
              <input
                id="cogs"
                inputMode="decimal"
                placeholder="0.00"
                value={cogs}
                aria-invalid={costInvalid}
                aria-describedby={costInvalid ? 'cogs-error' : undefined}
                onChange={(event) => setCogs(event.target.value)}
              />
              {costInvalid ? <span className="field-error" id="cogs-error">Enter what you paid, as a number.</span> : null}
            </div>
          </div>
          <div className="fee-table dlist-card">
            <ul className="dlist dlist-fees dlist--facts">
              <li className="dlist-head" aria-hidden="true">
                <span className="c-main">Marketplace</span><span className="c-struct">Fee structure</span><span className="c-fee">Est. fees</span><span className="c-net">Net payout</span><span className="c-margin">Net margin</span>
              </li>
              {rows.map((row) => (
                <li className={row.name === best.name ? 'dlist-row is-best' : 'dlist-row'} key={row.name}>
                  <div className="c-main">
                    <strong>{row.name}</strong>
                    {row.usesMarketPrice ? <p className="cell-sub">Market price {money(row.price)}</p> : null}
                    {/* No eBay price: say why, instead of quietly using the typed price */}
                    {row.name === 'eBay' && !row.usesMarketPrice && ebayMiss ? <p className="market-warning">{ebayMiss.message}</p> : null}
                  </div>
                  <span className="c-struct cell-muted" data-label="Fee structure">{row.structure}</span>
                  <span className="c-fee fee" data-label="Est. fees">{money(row.fee)}</span>
                  <strong className="c-net" data-label="Net payout">{money(row.net)}</strong>
                  <span className={row.name === best.name ? 'c-margin margin best' : 'c-margin margin'} data-label="Net margin">{row.margin.toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </div>
          <h3 className="panel-sub">Relative margin comparison</h3>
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
            <button
              className="btn btn-lg"
              type="button"
              disabled={!pricingCard || loading}
              onClick={() => navigate('/editor', { state: { pricingCard } })}
            >
              <Icon name="arrow-left" size={16} />Go back
            </button>
            <button
              className={loading ? 'btn btn-primary btn-lg is-busy' : 'btn btn-primary btn-lg'}
              type="button"
              disabled={!pricingCard || loading}
              onClick={goToPublisher}
            >
              {loading ? 'Loading prices…' : <>Proceed to publishing<Icon name="chevron-right" size={16} /></>}
            </button>
          </div>
        </section>
      </div>
    </>
  );
}
