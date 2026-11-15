// Publisher screen: every marketplace for a card, best first (highest payout after fees).
// Clicking a marketplace opens the card there in a new tab. Listing for the user isn't wired up yet.
// Opened two ways:
//   from Pricing: navigate('/publisher', { state: { publish } }) with the prices Pricing already loaded
//   from Drafts:  navigate('/publisher', { state: { card } }) with just the card, so this screen loads its prices
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { getPriceRecommendation } from '../../api/marketApi';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { rankMarketplaces } from '../../util/marketplaces';
import type { MarketplaceOption } from '../../util/marketplaces';
import type { MarketData } from '../../types/market';
import type { PricingCard, PublishState } from '../../types/publisher';

//-----------------
// Helper functions
//-----------------

// A marketplace's data from Pricing, or null if it's missing or isn't market data
function readMarket(value: unknown): MarketData | null {
  if (typeof value !== 'object' || value === null || !('marketplace' in value) || !('card' in value)) return null;
  return value as MarketData;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// What Pricing sent with navigate('/publisher', { state: { publish } }), or null if Publisher was opened another way
function readPublishState(state: unknown): PublishState | null {
  if (typeof state !== 'object' || state === null || !('publish' in state)) return null;

  const publish: unknown = state.publish;
  if (typeof publish !== 'object' || publish === null || !('card' in publish)) return null;

  const { card } = publish;
  if (typeof card !== 'object' || card === null || !('cardName' in card) || !('tcgplayerId' in card)) return null;
  if (typeof card.cardName !== 'string' || typeof card.tcgplayerId !== 'number') return null;

  return {
    card: card as PricingCard,
    tcgplayer: 'tcgplayer' in publish ? readMarket(publish.tcgplayer) : null,
    ebay: 'ebay' in publish ? readMarket(publish.ebay) : null,
    recommendedPrice: 'recommendedPrice' in publish ? numberOrNull(publish.recommendedPrice) : null,
    listPrice: 'listPrice' in publish ? numberOrNull(publish.listPrice) : null,
  };
}

// The card Drafts sent with navigate('/publisher', { state: { card } }), or null if there isn't one.
// It needs the exact card (tcgplayerId) to look up prices
function readDraftCard(state: unknown): PricingCard | null {
  if (typeof state !== 'object' || state === null || !('card' in state)) return null;

  const card: unknown = state.card;
  if (typeof card !== 'object' || card === null || !('game' in card) || !('cardName' in card) || !('tcgplayerId' in card)) return null;

  const { game, cardName, tcgplayerId } = card;
  if ((game !== 'Pokemon' && game !== 'Magic') || typeof cardName !== 'string' || typeof tcgplayerId !== 'number') return null;

  return {
    game,
    cardName,
    tcgplayerId,
    setName: 'setName' in card && typeof card.setName === 'string' ? card.setName : '',
    cardNumber: 'cardNumber' in card && typeof card.cardNumber === 'string' ? card.cardNumber : '',
    printing: 'printing' in card && typeof card.printing === 'string' ? card.printing : 'Normal',
    cardsightId: 'cardsightId' in card && typeof card.cardsightId === 'string' ? card.cardsightId : null,
  };
}

// A warning when fees would take most or all of the best marketplace's sale, or null when the payout is fine
function payoutWarning(best: MarketplaceOption): string | null {
  if (best.price === null || best.payout === null) return null;
  if (best.payout <= 0) return `Fees are more than this card sells for on ${best.marketplace.name}. It may not be worth selling on its own.`;
  if (best.payout < best.price / 2) return `Fees take ${Math.round(((best.price - best.payout) / best.price) * 100)}% of this sale on ${best.marketplace.name}.`;
  return null;
}

//-----------
// Components
//-----------

// One marketplace. A link that opens the card there in a new tab; the best one is shown larger
function MarketplaceLink({ option, best }: { option: MarketplaceOption; best: boolean }) {
  const { marketplace, price, fee, payout, url, note } = option;
  const classes = ['market-option', best ? 'is-best' : '', payout === null ? 'is-unavailable' : ''].filter(Boolean).join(' ');

  return (
    <a className={classes} href={url} target="_blank" rel="noopener noreferrer">
      <span className="market-main">
        <span className={`mark ${marketplace.markClass}`}><img src={marketplace.logo} alt="" /></span>
        <span>
          <strong>{marketplace.name}</strong>
          <span>{price === null || fee === null ? note : `Sells for ${money(price)} · fees ${money(fee)} (${marketplace.structure})`}</span>
          <span>{best ? `Go to ${marketplace.name} ↗` : `Open ${marketplace.name} ↗`}</span>
        </span>
      </span>
      <span className="market-payout">
        <strong className={payout !== null && payout < 0 ? 'is-negative' : undefined}>{payout === null ? '—' : money(payout)}</strong>
        <span>{payout === null ? 'no price' : 'you keep'}</span>
      </span>
    </a>
  );
}

//-------
// Screen
//-------

export function Publisher() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast } = useUi();
  // Only re-read when the history entry changes, not on every render
  const fromPricing = useMemo(() => readPublishState(location.state), [location.state]);
  const draftCard = useMemo(() => (fromPricing ? null : readDraftCard(location.state)), [fromPricing, location.state]);
  // The prices loaded here for a card from Drafts
  const [loaded, setLoaded] = useState<PublishState | null>(null);

  // From Drafts there are no prices yet, so get them. The backend saves them for a day, so this rarely uses API quota
  useEffect(() => {
    setLoaded(null);
    if (!draftCard) return;

    let cancelled = false;
    getPriceRecommendation(draftCard)
      .then((result) => {
        if (!cancelled) setLoaded({ card: draftCard, tcgplayer: result.tcgplayer, ebay: result.ebay, recommendedPrice: result.price, listPrice: null });
      })
      .catch((err) => {
        if (cancelled) return;
        toast(`Could not get prices: ${errorMessage(err)}`);
        // Still list the marketplaces, each without a price
        setLoaded({ card: draftCard, tcgplayer: null, ebay: null, recommendedPrice: null, listPrice: null });
      });

    // If a different card is sent before the prices arrive, ignore them
    return () => {
      cancelled = true;
    };
  }, [draftCard, toast]);

  const publish = fromPricing ?? loaded;
  const options = useMemo(() => (publish ? rankMarketplaces(publish) : []), [publish]);

  // A card from Drafts whose prices are still loading
  if (!publish && draftCard) {
    return (
      <>
        <PageHeader title="Choose a Marketplace" subtitle={`Getting prices for ${draftCard.cardName}…`} />
        <section className="panel">
          <p>Loading prices…</p>
        </section>
      </>
    );
  }

  // Opened from the sidebar or a new tab: there's no card
  if (!publish) {
    return (
      <>
        <PageHeader title="Choose a Marketplace" subtitle="Price a card first, then pick where to sell it." />
        <section className="panel">
          <p>No card to publish yet. Price a card, or pick a draft to publish.</p>
          <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>Go to Scanner</button>
        </section>
      </>
    );
  }

  const { card } = publish;
  // The best marketplace, only if it has a price. Otherwise every marketplace is listed the same way
  const best = options[0]?.payout != null ? options[0] : null;
  const others = best ? options.slice(1) : options;
  const priced = options.filter((option) => option.payout !== null).length;
  const warning = best ? payoutWarning(best) : null;

  return (
    <>
      <PageHeader
        title="Choose a Marketplace"
        subtitle="Ranked by what you keep after fees, using each marketplace's own price. Pick one to sell your card there."
      />
      <div className="publish">
        <section className="panel">
          <h2>Recommended</h2>
          {best ? (
            <>
              <MarketplaceLink option={best} best />
              <p className="market-reason">
                {priced > 1 ? 'Highest payout after fees.' : `The only marketplace with a price for this card.`} {best.note}.
              </p>
              {warning ? <p className="market-warning">{warning}</p> : null}
            </>
          ) : (
            <p className="market-warning">No marketplace has a price for this card yet, so there's nothing to recommend.</p>
          )}

          <h2>{best ? 'Other marketplaces' : 'Marketplaces'}</h2>
          {others.map((option) => <MarketplaceLink key={option.marketplace.name} option={option} best={false} />)}
        </section>

        <section className="panel">
          <h2>Card</h2>
          <div className="identity thumb">
            <img src={publish.tcgplayer?.card.imageUrl ?? '/assets/tcg-icon.svg'} alt="" />
            <div>
              <strong>{card.cardName}</strong>
              <span>{[card.game, card.setName, card.cardNumber, card.printing].filter(Boolean).join(' • ')}</span>
            </div>
          </div>
          <div className="recommend">
            <span>RECOMMENDED LIST PRICE</span>
            <strong>{publish.recommendedPrice === null ? '—' : money(publish.recommendedPrice)}</strong>
            {fromPricing ? <p>Your list price on Pricing: {publish.listPrice === null ? '—' : money(publish.listPrice)}</p> : null}
          </div>
          <div className="form-actions" style={{ flexDirection: 'column', alignItems: 'stretch', marginTop: 'auto' }}>
            {/* Back in history, so the previous screen keeps its card and doesn't start over */}
            <button className="btn" type="button" onClick={() => navigate(-1)}>{fromPricing ? 'Back to Pricing' : 'Back to Drafts'}</button>
            <button className="btn" type="button" onClick={() => navigate('/drafts')}>Cancel</button>
          </div>
        </section>
      </div>
    </>
  );
}
