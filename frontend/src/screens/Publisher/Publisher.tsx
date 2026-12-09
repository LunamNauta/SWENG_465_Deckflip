// Publisher screen: every marketplace for a card, best first (highest payout after fees), then publish the card.
// Publishing saves the card as 'published' with the chosen marketplaces as its sites, which the Overview then shows.
// eBay is real: when it's chosen, the card is listed live on eBay first (POST /api/ebay/publish), and only saved as published
// if that works. eBay needs an account connected and set up on Integrations, so until then its toggle leads there instead.
// The other marketplaces aren't connected yet: choosing them only records the site. Clicking a marketplace opens the card there in a new tab.
// Opened three ways:
//   from Pricing: navigate('/publisher', { state: { publish } }) with the prices Pricing already loaded
//   from Inventory:  navigate('/publisher', { state: { card } }) with just the card, so this screen loads its prices
//   from the sidebar: no card. Opens on the card Editor last sent to Pricing (publishState.ts), or the first draft
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { apiRequest } from '../../api/apiHelper';
import { getEbayStatus, previewEbayListing, publishToEbay } from '../../api/ebayApi';
import { getPriceRecommendation } from '../../api/marketApi';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { rankMarketplaces } from '../../util/marketplaces';
import type { MarketplaceOption } from '../../util/marketplaces';
import { clearPublishCard, readPublishCard } from '../../util/publishState';
import type { Game } from '../../types/drafts';
import type { EbayPreview, EbayPublishResult, EbayStatus } from '../../types/ebay';
import type { Inventory } from '../../types/inventories';
import type { EbayMiss, MarketData } from '../../types/market';
import type { PricingCard, PublishState } from '../../types/publisher';

// A draft card from the inventory, with the fields PUT /api/inventory/me takes. That route replaces the whole card, so every field is sent back
interface InventoryDraft {
  cardId: number; // The card's TCGplayer id
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
  cardImage: string;
  game: Game;
  grade: string;
  price: number | null;
  cardStatus: string;
  sites: string[];
}

// The marketplace that's really listed on. Matches the name in util/marketplaces.ts
const EBAY = 'eBay';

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

// Why eBay had no price, from Pricing, or null if it's missing or isn't a reason
function readEbayMiss(value: unknown): EbayMiss | null {
  if (typeof value !== 'object' || value === null || !('code' in value) || !('message' in value)) return null;
  return typeof value.message === 'string' ? (value as EbayMiss) : null;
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
    ebayMiss: 'ebayMiss' in publish ? readEbayMiss(publish.ebayMiss) : null,
    recommendedPrice: 'recommendedPrice' in publish ? numberOrNull(publish.recommendedPrice) : null,
    listPrice: 'listPrice' in publish ? numberOrNull(publish.listPrice) : null,
  };
}

// The card Inventory sent with navigate('/publisher', { state: { card } }), or null if there isn't one.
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

// The user's draft cards. One inventory row per user, holding a parallel array per field, so card i is index i of each array
function readDrafts(inventory: Inventory | null): InventoryDraft[] {
  const drafts: InventoryDraft[] = [];
  inventory?.cardId?.forEach((id, i) => {
    const cardStatus = (inventory.status?.[i] ?? 'draft').toLowerCase();
    if (cardStatus !== 'draft') return;
    drafts.push({
      cardId: Number(id),
      cardName: inventory.cardName?.[i] ?? '',
      setName: inventory.setName?.[i] ?? '',
      cardNumber: inventory.cardNumber?.[i] ?? '',
      printing: inventory.printing?.[i] ?? '',
      cardImage: inventory.cardImage?.[i] ?? '',
      game: inventory.game?.[i] ?? 'Pokemon',
      grade: inventory.grade?.[i] ?? '',
      price: inventory.value?.[i] ?? null,
      cardStatus,
      sites: inventory.sites?.[i] ?? [],
    });
  });
  return drafts;
}

// What getPriceRecommendation needs. The inventory doesn't keep CardSight's id, so eBay finds the card by name, set and number
function toPricingCard(draft: InventoryDraft): PricingCard {
  return {
    game: draft.game,
    cardName: draft.cardName,
    setName: draft.setName,
    cardNumber: draft.cardNumber,
    printing: draft.printing,
    tcgplayerId: draft.cardId,
    cardsightId: null,
  };
}

// TCGplayer gives every printing of a card the same id, so the printing has to match too
const sameCard = (a: PricingCard, b: PricingCard): boolean => a.tcgplayerId === b.tcgplayerId && a.printing === b.printing;

// The draft with this TCGplayer id, preferring the same printing. -1 if there isn't one
function findDraft(drafts: InventoryDraft[], tcgplayerId: number | null, printing?: string): number {
  if (tcgplayerId === null) return -1;
  const exact = drafts.findIndex((draft) => draft.cardId === tcgplayerId && draft.printing === printing);
  return exact >= 0 ? exact : drafts.findIndex((draft) => draft.cardId === tcgplayerId);
}

// GET /api/inventory/me answers 404 with this message until the user has saved their first card. That's an empty list, not an error
const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');

// A warning when fees would take most or all of the best marketplace's sale, or null when the payout is fine
function payoutWarning(best: MarketplaceOption): string | null {
  if (best.price === null || best.payout === null) return null;
  if (best.payout <= 0) return `Fees are more than this card sells for on ${best.marketplace.name}. It may not be worth selling on its own.`;
  if (best.payout < best.price / 2) return `Fees take ${Math.round(((best.price - best.payout) / best.price) * 100)}% of this sale on ${best.marketplace.name}.`;
  return null;
}

// The line under eBay's toggle while it can't be listed on yet, saying what's left. Clicking the toggle goes to Integrations
function ebaySetupHint(status: EbayStatus | null): string {
  if (status === null) return 'Checking your eBay account…';
  if (!status.configured) return "eBay isn't set up on this server";
  if (!status.connected) return 'Connect eBay to list here →';
  return 'Finish eBay setup to list here →';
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
          <span className="market-open">{best ? `Go to ${marketplace.name}` : `Open ${marketplace.name}`}<Icon name="external" size={12} /><span className="sr-only"> (opens in a new tab)</span></span>
        </span>
      </span>
      <span className="market-payout">
        <strong className={payout !== null && payout < 0 ? 'is-negative' : undefined}>{payout === null ? '—' : money(payout)}</strong>
        <span>{payout === null ? 'no price' : 'you keep'}</span>
      </span>
    </a>
  );
}

// One marketplace the card can be published to. When it's on, publishing saves it in the card's sites.
// hint replaces the line under the name, e.g. to say eBay needs setting up first. note is added after it
function SiteToggle({ option, on, onToggle, hint, note }: { option: MarketplaceOption; on: boolean; onToggle: () => void; hint?: string; note?: string }) {
  const { marketplace, payout } = option;

  return (
    <button className={on ? 'channel is-on' : 'channel'} type="button" aria-pressed={on} onClick={onToggle}>
      <span className="channel-main">
        <span className={`mark sm ${marketplace.markClass}`}><img src={marketplace.logo} alt="" /></span>
        <span>
          <strong>{marketplace.name}</strong>
          <span>{hint ?? (payout === null ? 'No price yet' : `You keep ${money(payout)}`)}{note ? ` · ${note}` : ''}</span>
        </span>
      </span>
      <span className="check">{on ? <Icon name="check" size={13} /> : null}</span>
    </button>
  );
}

//-------
// Screen
//-------

export function Publisher() {
  const location = useLocation();
  const navigate = useNavigate();
  const { toast, confirm } = useUi();
  // The card sent here from Pricing or Inventory, if any. Only re-read when the history entry changes, not on every render
  const fromPricing = useMemo(() => readPublishState(location.state), [location.state]);
  const sentCard = useMemo(() => fromPricing?.card ?? readDraftCard(location.state), [fromPricing, location.state]);

  const [drafts, setDrafts] = useState<InventoryDraft[]>([]);
  const [loadingDrafts, setLoadingDrafts] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Index into drafts. null when the card sent here isn't one of the drafts, or there are no drafts
  const [selected, setSelected] = useState<number | null>(null);
  // The prices loaded here, for a card Pricing didn't send prices for
  const [loaded, setLoaded] = useState<PublishState | null>(null);
  // The marketplaces the user turned on. null until they change one, so it follows the ranking: every marketplace with a price
  const [picked, setPicked] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  // eBay: where the user is in setting it up (null until loaded), and what would be listed for the chosen draft
  const [ebayStatus, setEbayStatus] = useState<EbayStatus | null>(null);
  const [ebayPreview, setEbayPreview] = useState<EbayPreview | null>(null);
  const [ebayPreviewError, setEbayPreviewError] = useState<string | null>(null);
  // The title if the user changed it. null means use the one made from the card
  const [ebayTitle, setEbayTitle] = useState<string | null>(null);
  // The card just listed on eBay, kept on screen so the user can open it
  const [ebayLive, setEbayLive] = useState<EbayPublishResult | null>(null);

  // Whether eBay can be listed on. No answer, or an error, counts as not ready: the toggle then leads to Integrations
  useEffect(() => {
    let cancelled = false;
    getEbayStatus()
      .then((status) => {
        if (!cancelled) setEbayStatus(status);
      })
      .catch(() => {
        // Leave it null. Every other marketplace still works without eBay
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Load the drafts, then open on the card sent here, else the card Editor last sent to Pricing, else the first draft
  useEffect(() => {
    let cancelled = false;
    apiRequest<Inventory>('/api/inventory/me')
      .then((inventory) => {
        if (cancelled) return;
        const found = readDrafts(inventory);
        const remembered = readPublishCard();
        let index = -1;
        if (sentCard) index = findDraft(found, sentCard.tcgplayerId, sentCard.printing);
        else if (remembered !== null) index = findDraft(found, remembered);

        setDrafts(found);
        // A card sent here that isn't a draft is still ranked, it just can't be published
        if (index >= 0) setSelected(index);
        else setSelected(sentCard || found.length === 0 ? null : 0);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = errorMessage(err);
        if (!isNoInventory(message)) setLoadError(message);
      })
      .finally(() => {
        if (!cancelled) setLoadingDrafts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [sentCard]);

  // The card being ranked and published: the picked draft, or the card sent here.
  // The card sent here wins when it's the same draft, since only it has CardSight's id
  const draft = selected === null ? null : drafts[selected] ?? null;
  const card = useMemo((): PricingCard | null => {
    if (!draft) return sentCard;
    const fromDraft = toPricingCard(draft);
    return sentCard && sameCard(sentCard, fromDraft) ? sentCard : fromDraft;
  }, [draft, sentCard]);

  // Pricing already loaded this card's prices. Any other card's prices are loaded here
  const usePricing = fromPricing !== null && card !== null && sameCard(fromPricing.card, card);

  // The backend saves prices for a day, so this rarely uses API quota
  useEffect(() => {
    setLoaded(null);
    if (!card || usePricing) return;

    let cancelled = false;
    getPriceRecommendation(card)
      .then((result) => {
        if (!cancelled) {
          setLoaded({ card, tcgplayer: result.tcgplayer, ebay: result.ebay, ebayMiss: result.ebayMiss ?? null, recommendedPrice: result.price, listPrice: null });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        toast(`Could not get prices: ${errorMessage(err)}`);
        // Still list the marketplaces, each without a price
        setLoaded({ card, tcgplayer: null, ebay: null, ebayMiss: null, recommendedPrice: null, listPrice: null });
      });

    // If a different card is picked before the prices arrive, ignore them
    return () => {
      cancelled = true;
    };
  }, [card, usePricing, toast]);

  // loaded can still be the last card's prices for one render after the card changes, so check it's this card's
  const publish = usePricing ? fromPricing : loaded && card && sameCard(loaded.card, card) ? loaded : null;
  const options = useMemo(() => (publish ? rankMarketplaces(publish) : []), [publish]);

  const ebayReady = ebayStatus?.ready === true;
  const ranked = options.map((option) => option.marketplace.name);
  // eBay is only on by default once it can really be listed on. Otherwise publishing would fail until the user turned it off
  const defaults = options
    .filter((option) => option.payout !== null && (option.marketplace.name !== EBAY || ebayReady))
    .map((option) => option.marketplace.name);
  const chosen = picked ?? defaults;
  // Saved in ranking order, best first
  const sites = ranked.filter((name) => chosen.includes(name) && (name !== EBAY || ebayReady));
  const listsOnEbay = sites.includes(EBAY);

  // The price saved with the card when it's published, and where it came from: the list price typed on Pricing,
  // else the recommended price, else the best marketplace's price. null when there's no price at all
  const top = options[0];
  const publishPrice =
    publish?.listPrice != null ? { amount: publish.listPrice, from: 'your list price on Pricing' }
    : publish?.recommendedPrice != null ? { amount: publish.recommendedPrice, from: 'the recommended price' }
    : top?.price != null ? { amount: top.price, from: `the ${top.marketplace.name} price` }
    : null;

  // When eBay is chosen, ask what would be listed: the title (which the user can change) and anything that would stop it.
  // Sent to the backend by card and printing, which is how it finds the draft's condition and grading details
  const draftCardId = draft?.cardId ?? null;
  const draftPrinting = draft?.printing ?? null;
  useEffect(() => {
    setEbayPreview(null);
    setEbayPreviewError(null);
    setEbayTitle(null);
    if (draftCardId === null || draftPrinting === null || !listsOnEbay) return;

    let cancelled = false;
    previewEbayListing(draftCardId, draftPrinting)
      .then((preview) => {
        if (!cancelled) setEbayPreview(preview);
      })
      .catch((err: unknown) => {
        if (!cancelled) setEbayPreviewError(errorMessage(err));
      });

    return () => {
      cancelled = true;
    };
  }, [draftCardId, draftPrinting, listsOnEbay]);

  // The title that would be listed, and whether eBay is holding up the publish and why
  const titleShown = ebayTitle ?? ebayPreview?.title ?? '';
  const ebayBlock: string | null = !listsOnEbay ? null
    : publishPrice === null ? 'eBay needs a price, and this card has none.'
    : ebayPreviewError ? null // Shown on its own below
    : ebayPreview === null ? 'Checking the eBay listing…'
    : ebayPreview.problems.length > 0 ? 'Fix the problems above to list on eBay, or turn eBay off.'
    : titleShown.trim() === '' ? 'The eBay title can\'t be empty.'
    : null;
  const ebayBlocked = listsOnEbay && (ebayBlock !== null || ebayPreviewError !== null);

  function toggleSite(name: string) {
    const current = picked ?? defaults;
    setPicked(current.includes(name) ? current.filter((site) => site !== name) : [...current, name]);
  }

  function pickDraft(value: string) {
    setSelected(value === '' ? null : Number(value));
    setPicked(null);
  }

  async function publishCard() {
    if (!draft || sites.length === 0 || saving || ebayBlocked) return;

    // A live eBay listing is a real listing on a real account, so ask first. The sandbox is eBay's test site, so it just goes
    if (listsOnEbay && publishPrice && ebayStatus?.environment !== 'sandbox') {
      const sure = await confirm({
        title: 'List this card on eBay?',
        message: `"${titleShown || draft.cardName}" will go live on eBay at ${money(publishPrice.amount)}.`,
        confirmLabel: 'List on eBay',
      });
      if (!sure) return;
    }
    setSaving(true);

    // Set once the card is live on eBay, so a failure after that can say so instead of looking like nothing happened
    let listed: EbayPublishResult | null = null;
    try {
      // eBay first. It's the one that can be refused, and nothing should say "published" if it was
      if (listsOnEbay && publishPrice) {
        const edited = ebayTitle !== null && ebayTitle.trim() !== ebayPreview?.title ? ebayTitle.trim() : undefined;
        listed = await publishToEbay({
          tcgplayerId: draft.cardId,
          printing: draft.printing,
          price: publishPrice.amount,
          ...(edited !== undefined ? { title: edited } : {}),
        });
        setEbayLive(listed);
      }

      // The route answers null when the card isn't in the inventory
      const saved = await apiRequest<Inventory | null>(
        '/api/inventory/me',
        'PUT',
        { 'Content-Type': 'application/json' },
        // Without a price, Overview and Inventory count the card as $0. Keep the draft's own price if there's nothing better
        { ...draft, price: publishPrice?.amount ?? draft.price, cardStatus: 'published', sites },
      );
      if (!saved) throw new Error('That card is no longer in your inventory.');

      toast(`${draft.cardName} published to ${sites.length} marketplace${sites.length === 1 ? '' : 's'}.${listed ? ' It is live on eBay.' : ''}`);
      // It isn't a draft anymore, so don't open on it again
      clearPublishCard();
      const remaining = drafts.filter((_, i) => i !== selected);
      setDrafts(remaining);
      // Move on to the next draft. With none left, the card sent here shows again, marked as not a draft
      setSelected(remaining.length > 0 ? 0 : null);
      setPicked(null);
    }
    catch (err) {
      if (listed) {
        // The listing exists, but Deckflip couldn't record it. Say so clearly: a second publish would find it already live
        toast(`${draft.cardName} is live on eBay, but Deckflip couldn't save that: ${errorMessage(err)}. Don't publish it again; check Integrations.`);
      }
      else {
        toast(`Could not publish: ${errorMessage(err)}`);
      }
    }
    finally {
      setSaving(false);
    }
  }

  // The card that was just listed on eBay. Shown in both layouts below, since publishing the last draft switches to the empty one
  const liveBanner = ebayLive ? (
    <div className="ebay-live" role="status">
      <span className="pill pill-green"><span className="pill-dot" />Live on eBay</span>
      <a href={ebayLive.url} target="_blank" rel="noopener noreferrer">{ebayLive.title}<Icon name="external" size={13} /><span className="sr-only"> (opens in a new tab)</span></a>
    </div>
  ) : null;

  // No card sent here, and no draft to open on
  if (!card) {
    return (
      <>
        <PageHeader title="Publish a card" subtitle="Price a card first, then pick where to sell it." />
        {liveBanner}
        <section className="panel" aria-busy={loadingDrafts}>
          {loadingDrafts ? (
            <div className="skeleton-lines" role="status" aria-label="Loading your drafts">
              <Skeleton width="40%" height={18} /><Skeleton width="70%" /><Skeleton width="55%" />
            </div>
          ) : null}
          {!loadingDrafts && loadError ? <Notice tone="error" title="Could not load your drafts">{loadError}</Notice> : null}
          {!loadingDrafts && !loadError ? (
            <EmptyState
              icon="upload"
              title="No drafts to publish"
              action={<button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}><Icon name="scan" size={16} />Go to Scanner</button>}
            >
              Scan or add a card, then publish it here.
            </EmptyState>
          ) : null}
        </section>
      </>
    );
  }

  // The best marketplace, only if it has a price. Otherwise every marketplace is listed the same way
  const best = options[0]?.payout != null ? options[0] : null;
  const others = best ? options.slice(1) : options;
  const priced = options.filter((option) => option.payout !== null).length;
  const warning = best ? payoutWarning(best) : null;
  const image = draft?.cardImage || publish?.tcgplayer?.card.imageUrl || '/assets/tcg-icon.svg';

  return (
    <>
      <PageHeader
        title="Publish a card"
        subtitle="Ranked by what you keep after fees, using each marketplace's own price. Pick where to list your card, then publish it."
      />
      {liveBanner}
      <div className="publish">
        <section className="panel">
          {!publish ? (
            <div className="skeleton-lines" role="status" aria-label={`Getting prices for ${card.cardName}`}>
              <Skeleton width="30%" height={16} />
              <Skeleton width="100%" height={92} />
              <Skeleton width="30%" height={16} />
              <Skeleton width="100%" height={72} />
              <Skeleton width="100%" height={72} />
            </div>
          ) : (
            <>
              <h2>Recommended</h2>
              {best ? (
                <>
                  <MarketplaceLink option={best} best />
                  <p className="market-reason">
                    {priced > 1 ? 'Highest payout after fees.' : 'The only marketplace with a price for this card.'} {best.note}.
                  </p>
                  {warning ? <Notice tone="warning">{warning}</Notice> : null}
                </>
              ) : (
                <Notice tone="warning">No marketplace has a price for this card yet, so there's nothing to recommend.</Notice>
              )}

              <h2>{best ? 'Other marketplaces' : 'Marketplaces'}</h2>
              {others.map((option) => <MarketplaceLink key={option.marketplace.name} option={option} best={false} />)}
            </>
          )}
        </section>

        <section className="panel">
          <h2>Card</h2>
          {drafts.length > 0 ? (
            <div className="field">
              <label htmlFor="publish-card">Card to publish</label>
              <span className="select-wrap">
                <select id="publish-card" value={selected ?? ''} onChange={(event) => pickDraft(event.target.value)}>
                  {selected === null ? <option value="">{card.cardName} (not one of your drafts)</option> : null}
                  {drafts.map((item, index) => (
                    <option key={`${item.cardId}-${item.printing}-${index}`} value={index}>
                      {item.cardName} · {item.setName}{item.cardNumber ? ` · ${item.cardNumber}` : ''}{item.printing ? ` · ${item.printing}` : ''}
                    </option>
                  ))}
                </select>
              </span>
            </div>
          ) : null}
          {loadError ? <Notice tone="error" title="Could not load your drafts">{loadError}</Notice> : null}
          <div className="identity thumb">
            <img src={image} alt={`${card.cardName} card`} />
            <div>
              <strong>{card.cardName}</strong>
              <span>{[card.game, card.setName, card.cardNumber, card.printing].filter(Boolean).join(' • ')}</span>
            </div>
          </div>
          <div className="recommend">
            <span>Recommended list price</span>
            {publish ? <strong>{publish.recommendedPrice == null ? '—' : money(publish.recommendedPrice)}</strong> : <Skeleton width={120} height={36} />}
            {usePricing ? <p>Your list price on Pricing: {fromPricing.listPrice === null ? '—' : money(fromPricing.listPrice)}</p> : null}
          </div>

          <h2>List on</h2>
          {/* Say it before anyone asks: publishing to the others shows them on the card, but nothing is listed there */}
          <p className="market-reason">Only eBay is connected, so it's the only place your card is listed for real. The others are saved on the card in Deckflip until they're connected.</p>
          {loadingDrafts ? <Skeleton width="100%" height={60} /> : null}
          {!loadingDrafts && !draft ? (
            <Notice tone="warning">This card isn't one of your drafts (it may already be published), so it can't be published from here.</Notice>
          ) : null}
          {draft && publish ? options.map((option) => {
            const name = option.marketplace.name;
            // eBay needs an account connected and set up. Until then its toggle is a way there, not an on/off switch
            const needsSetup = name === EBAY && !ebayReady;
            return (
              <SiteToggle
                key={name}
                option={option}
                on={chosen.includes(name) && !needsSetup}
                hint={needsSetup ? ebaySetupHint(ebayStatus) : undefined}
                note={name === EBAY ? undefined : 'Not connected yet'}
                onToggle={needsSetup ? () => navigate('/integrations') : () => toggleSite(name)}
              />
            );
          }) : null}

          {draft && publish && listsOnEbay ? (
            <div className="ebay-listing-box">
              <h3>eBay listing</h3>
              <p className="market-reason">Publishing lists this card live on eBay{ebayStatus?.environment === 'sandbox' ? ' (sandbox: eBay\'s test site, so it isn\'t a real sale)' : ''}.</p>
              {ebayPreviewError ? <Notice tone="error">{ebayPreviewError}</Notice> : null}
              {!ebayPreview && !ebayPreviewError ? <Skeleton width="100%" height={44} /> : null}
              {ebayPreview ? (
                <>
                  <div className="field">
                    <label htmlFor="ebay-title">Title <span className="tnum">({titleShown.length}/80)</span></label>
                    <input id="ebay-title" value={titleShown} maxLength={80} onChange={(event) => setEbayTitle(event.target.value)} />
                  </div>
                  <p className="market-reason">{ebayPreview.conditionLabel}</p>
                  {ebayPreview.problems.map((problem) => <Notice tone="error" key={problem}>{problem}</Notice>)}
                  {ebayPreview.warnings.map((warn) => <Notice tone="warning" key={warn}>{warn}</Notice>)}
                </>
              ) : null}
              {ebayBlock ? <p className="market-warning">{ebayBlock}</p> : null}
            </div>
          ) : null}

          <div className="form-actions publish-actions">
            {draft && publish ? (
              <p className="market-reason">
                {publishPrice
                  ? `Will publish at ${money(publishPrice.amount)} (${publishPrice.from}).`
                  : 'No price found, so the card will be published without one.'}
              </p>
            ) : null}
            <button
              className={saving ? 'btn btn-primary btn-lg is-busy' : 'btn btn-primary btn-lg'}
              type="button"
              disabled={saving || !draft || !publish || sites.length === 0 || ebayBlocked}
              onClick={publishCard}
            >
              {saving ? 'Publishing…' : `Publish to ${sites.length} marketplace${sites.length === 1 ? '' : 's'}`}
            </button>
            {/* Back in history, so the previous screen keeps its card and doesn't start over */}
            {sentCard ? (
              <button className="btn" type="button" onClick={() => navigate(-1)}><Icon name="arrow-left" size={16} />{fromPricing ? 'Back to pricing' : 'Back to drafts'}</button>
            ) : null}
            <button className="btn btn-ghost" type="button" onClick={() => navigate('/drafts')}>Cancel</button>
          </div>
        </section>
      </div>
    </>
  );
}
