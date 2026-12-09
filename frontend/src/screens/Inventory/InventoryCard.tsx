// One saved card: its price front and center with the key numbers, the 7-day chart, and the user's own copy.
// Opened from Inventory; back arrow returns there.
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { formatMove, last7Days, percentChange, shortDate, TrendLine } from '../../components/TrendChart';
import { Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { useUi } from '../../components/UiContext';
import type { Game, InvCard, Inventory } from '../../types/inventories';
import type { CardPriceTrend, MarketData } from '../../types/market';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

const GAME_LABEL: Record<Game, string> = {
  Pokemon: 'Pokémon',
  Magic: 'Magic: The Gathering',
};

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

// The inventory stores the status in lowercase ('draft', 'published', 'sold'). The screen shows 'Draft'
function statusLabel(status: string | undefined): string {
  return status ? status.charAt(0).toUpperCase() + status.slice(1).toLowerCase() : 'Draft';
}

const STATUS_PILL: Record<string, string> = {
  Draft: 'pill-amber',
  Published: 'pill-green',
  Sold: 'pill-purple',
};

// '+$2.10' or '-$0.45'
function signedMoney(amount: number): string {
  return `${amount < 0 ? '-' : '+'}${money(Math.abs(amount))}`;
}

// '$1,250.5' -> 1250.5, rounded to cents. null for anything that isn't a price above $0
function readAmount(text: string): number | null {
  const amount = Number(text.replace(/[$,\s]/g, ''));
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : null;
}

export function InventoryCard() {
  // The Inventory screen links here with the card's TCGplayer id (/inventory/:id), not a draft id
  const routeParams = useParams();
  const navigate = useNavigate();
  const { setPage, toast } = useUi();
  const id = Number(routeParams.cardId ?? routeParams.draftId);
  // The form open under "Your copy": a new price for the listing, or what the card sold for. One at a time
  const [form, setForm] = useState<'price' | 'sold' | null>(null);
  const [amountText, setAmountText] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [card, setCard] = useState<InvCard | null>(null);
  const [trends, setTrends] = useState<CardPriceTrend | null>(null);
  const [tcgplayer, setTcgplayer] = useState<MarketData | null>(null);
  const [loading, setLoading] = useState(true);
  const [levelsLoading, setLevelsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [levelsError, setLevelsError] = useState<string | null>(null);

  useEffect(() => {
    if (!Number.isFinite(id)) {
      setError('That card link is invalid.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setLevelsError(null);
    setTcgplayer(null);

    // One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<Inventory>('/api/inventory/me')
      .then(async (inventory) => {
        if (cancelled) return;
        // If the same card was added twice, this is the first copy
        const i = inventory?.cardId?.findIndex((cardId) => Number(cardId) === id) ?? -1;
        if (!inventory || i === -1) {
          setError('That card is not in your inventory.');
          return;
        }
        const found: InvCard = {
          cardId: String(inventory.cardId[i]),
          name: inventory.cardName?.[i] ?? '',
          setName: inventory.setName?.[i] ?? '',
          cardNumber: inventory.cardNumber?.[i] ?? '',
          printing: inventory.printing?.[i] ?? '',
          image: inventory.cardImage?.[i] ?? '',
          game: (inventory.game?.[i] as Game) ?? 'Pokemon',
          grade: inventory.grade?.[i] ?? '',
          value: inventory.value?.[i] ?? 0,
          status: inventory.status?.[i] as InvCard['status'],
          sites: inventory.sites?.[i] ?? [],
        };
        setCard(found);

        const tcgParams = new URLSearchParams({
          marketplace: 'tcgplayer',
          tcgplayer_id: String(id),
          printing: found.printing,
        });
        setLevelsLoading(true);
        apiRequest<MarketData>(`/api/market/data?${tcgParams}`)
          .then((data) => {
            if (!cancelled) setTcgplayer(data);
          })
          .catch((err: unknown) => {
            if (!cancelled) setLevelsError(errorMessage(err));
          })
          .finally(() => {
            if (!cancelled) setLevelsLoading(false);
          });


        const params = new URLSearchParams({ tcgplayerId: String(id) });
        const data = await apiRequest<CardPriceTrend>(`/api/market/trends?${params}`);
        if (!cancelled) setTrends(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // The backend answers 404 "You have no inventory yet" for a user who hasn't saved a card
        const message = errorMessage(err);
        setError(message.toLowerCase().includes('no inventory yet') ? 'That card is not in your inventory.' : message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  // There is no PageHeader here, so the tab title and the phone's top bar are set by hand
  useEffect(() => {
    setPage('Card details');
    document.title = `${card?.name || 'Card details'} · Deck Flip`;
  }, [card?.name, setPage]);

  const cardPoints = useMemo(
    () => last7Days(trends?.card.points ?? []),
    [trends],
  );
  const cardValues = cardPoints.map((point) => point.marketPrice);
  const latestCard = cardPoints[cardPoints.length - 1];

  // The headline price is the chart's latest day, so the two always match. Cards without history (under $1) use TCGplayer's current price
  const marketPrice = latestCard?.marketPrice ?? tcgplayer?.marketPrice ?? null;
  const change = percentChange(cardValues);
  const changePill = change === null ? 'pill pill-amber' : change < 0 ? 'pill pill-rose' : 'pill pill-green';
  // The 7-day range, from the same daily prices the chart draws
  const weekLow = cardValues.length > 0 ? Math.min(...cardValues) : null;
  const weekHigh = cardValues.length > 0 ? Math.max(...cardValues) : null;
  const status = statusLabel(card?.status);
  // The inventory has no price for a card until it's published. 0 means none
  const yourPrice = card && card.value > 0 ? card.value : null;

  // The row under the price. TCGAPI gives the lowest and median listing; the 7-day low and high come from the price history
  const listingNote = tcgplayer?.listingsCount != null ? `${tcgplayer.listingsCount} listings on TCGplayer` : 'TCGplayer';
  const stats = [
    { label: 'Lowest listing', value: tcgplayer?.lowPrice ?? null, note: listingNote },
    { label: 'Median listing', value: tcgplayer?.medianPrice ?? null, note: 'TCGplayer' },
    { label: '7-day low', value: weekLow, note: 'Market price' },
    { label: '7-day high', value: weekHigh, note: 'Market price' },
  ];

  // Open Pricing with this card, the same way the Editor does, to see fees and payouts on each marketplace
  function priceThisCard() {
    if (!card) return;
    const pricingCard = {
      game: card.game,
      cardName: card.name,
      setName: card.setName,
      cardNumber: card.cardNumber ?? '',
      printing: card.printing,
      tcgplayerId: id,
      cardsightId: null,
    };
    navigate('/pricing', { state: { card: pricingCard } });
  }

  // Opens one of the forms, filled in with the card's current price
  function openForm(which: 'price' | 'sold') {
    setForm(which);
    setAmountText(yourPrice === null ? '' : yourPrice.toFixed(2));
    setAmountError(null);
  }

  // Edit price keeps the card published at the new price. Mark as sold records the sale at the amount typed, which can
  // differ from the listing (an accepted offer, say). Both save with the same request the Publisher uses
  async function submitForm(event: FormEvent) {
    event.preventDefault();
    if (!card || form === null) return;
    const amount = readAmount(amountText);
    if (amount === null) {
      setAmountError('Enter a price above $0, like 12.50.');
      return;
    }
    const sold = form === 'sold';

    setSaving(true);
    try {
      // The route answers null when the card isn't in the inventory
      const saved = await apiRequest<Inventory | null>('/api/inventory/me', 'PUT', { 'Content-Type': 'application/json' }, {
        cardId: id,
        cardName: card.name,
        setName: card.setName,
        cardNumber: card.cardNumber ?? '',
        printing: card.printing,
        cardImage: card.image,
        game: card.game,
        grade: card.grade,
        price: amount,
        cardStatus: sold ? 'sold' : 'published',
        sites: card.sites,
      });
      if (!saved) throw new Error('That card is no longer in your inventory.');
      setCard({ ...card, value: amount, status: sold ? 'Sold' : card.status });
      toast(sold ? `${card.name} marked as sold for ${money(amount)}.` : `${card.name} is now listed at ${money(amount)}.`, 'success');
      setForm(null);
    }
    catch (err) {
      toast(`Could not save: ${errorMessage(err)}`, 'error');
    }
    finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div className="detail-nav">
        <button className="btn" type="button" onClick={() => navigate('/inventory')}>
          <Icon name="arrow-left" size={16} />Back to inventory
        </button>
      </div>

      {loading && !card ? (
        <section className="card detail-hero" role="status" aria-label="Loading card">
          <Skeleton width={200} height={280} />
          <div className="detail-info">
            <Skeleton width="50%" height={28} />
            <Skeleton width="35%" height={13} />
            <Skeleton width={160} height={40} />
            <Skeleton width="100%" height={64} />
          </div>
        </section>
      ) : null}
      {error && !card ? (
        <Notice
          tone="error"
          title="Could not open this card"
          action={<button className="btn btn-sm" type="button" onClick={() => navigate('/inventory')}>Back to inventory</button>}
        >
          {error}
        </Notice>
      ) : null}

      {card ? (
        // The card, its price and the key numbers together, so the price is the first thing the user sees
        <section className="card detail-hero">
          <img
            className="detail-art"
            src={card.image || tcgplayer?.card.imageUrl || PLACEHOLDER_IMAGE}
            alt={`${card.name} card`}
          />
          <div className="detail-info">
            <div className="detail-name-row">
              <h1>{card.name}</h1>
              <span className={`pill ${STATUS_PILL[status] ?? 'pill-amber'}`}>{status}</span>
            </div>
            <p className="detail-meta">
              {[GAME_LABEL[card.game], card.setName, card.cardNumber, card.printing, tcgplayer?.card.rarity]
                .filter(Boolean)
                .join(' · ')}
            </p>

            <div className="detail-price-row">
              <strong className="detail-price-now">{marketPrice === null ? '—' : money(marketPrice)}</strong>
              <span className={changePill}>{cardValues.length > 1 ? `${formatMove(cardValues)} · 7 days` : 'No 7-day change yet'}</span>
            </div>
            <p className="detail-price-note">
              TCGplayer market price{latestCard ? ` on ${shortDate(latestCard.date)}` : ''}
            </p>

            <div className="detail-stats">
              {stats.map((stat) => (
                <div className="detail-stat" key={stat.label}>
                  <span>{stat.label}</span>
                  {stat.value === null && (levelsLoading || loading) ? <Skeleton width={70} height={20} /> : <strong>{stat.value === null ? '—' : money(stat.value)}</strong>}
                  <small>{stat.note}</small>
                </div>
              ))}
            </div>
            {levelsError ? <Notice tone="warning">Couldn't load TCGplayer listing prices: {levelsError}</Notice> : null}

            <div className="detail-actions">
              <button className="btn btn-primary" type="button" onClick={priceThisCard}>
                <Icon name="tag" size={16} />Price this card
              </button>
            </div>
          </div>
        </section>
      ) : null}

      {card ? (
        <div className="detail-layout">
          <section className="card chart-card detail-chart">
            <div className="chart-head">
              <div>
                <h2>Market price · last 7 days</h2>
                <p>
                  Each day's TCGplayer market price
                  {cardPoints.length > 0 ? ` · ${cardPoints.length} days` : ''}
                </p>
              </div>
            </div>
            {error ? <p className="trend-empty">{error}</p> : null}
            {loading && !error ? <Skeleton width="100%" height={220} /> : null}
            {!error && !loading ? (
              <TrendLine
                points={cardPoints.map((point) => ({ date: point.date, value: point.marketPrice }))}
                stroke="var(--cyan)"
                empty="No daily prices for this card in the last 7 days. History is available for cards with a market price of at least $1."
              />
            ) : null}
            {cardPoints.length > 0 ? (
              <div className="legend">
                <span className="pill pill-cyan">
                  <span className="pill-dot" />
                  {shortDate(cardPoints[0]!.date)} – {shortDate(cardPoints[cardPoints.length - 1]!.date)}
                </span>
              </div>
            ) : null}
          </section>

          {/* The user's own copy: what they have, where it's published, and their price against the market */}
          <section className="card detail-side">
            <h2>Your copy</h2>
            <div className="copy-rows">
              <div className="copy-row">
                <span>Condition</span>
                <strong>{card.grade || 'Ungraded'}</strong>
              </div>
              <div className="copy-row">
                <span>Status</span>
                <span className={`pill ${STATUS_PILL[status] ?? 'pill-amber'}`}>{status}</span>
              </div>
              <div className="copy-row">
                <span>Published on</span>
                <strong>{card.sites.length > 0 ? card.sites.join(', ') : 'Not published yet'}</strong>
              </div>
              <div className="copy-row">
                <span>Your price</span>
                <strong>{yourPrice === null ? 'Not priced yet' : money(yourPrice)}</strong>
              </div>
              {yourPrice !== null && marketPrice !== null ? (
                <div className="copy-row">
                  <span>Vs market</span>
                  <strong className={yourPrice >= marketPrice ? 'is-up' : 'is-down'}>{signedMoney(yourPrice - marketPrice)}</strong>
                </div>
              ) : null}
            </div>
            {/* Only a published card can be repriced or sold here. Drafts are priced and published through Pricing first */}
            {status === 'Published' && form === null ? (
              <div className="detail-actions">
                <button className="btn" type="button" onClick={() => openForm('price')}>
                  <Icon name="tag" size={16} />Edit price
                </button>
                <button className="btn" type="button" onClick={() => openForm('sold')}>
                  <Icon name="check-circle" size={16} />Mark as sold
                </button>
              </div>
            ) : null}
            {form !== null ? (
              <form onSubmit={(event) => void submitForm(event)} noValidate>
                <div className="field">
                  <label htmlFor="copy-amount">{form === 'price' ? 'NEW PRICE ($)' : 'SOLD FOR ($)'}</label>
                  <input
                    id="copy-amount"
                    inputMode="decimal"
                    autoFocus
                    value={amountText}
                    aria-invalid={amountError !== null}
                    aria-describedby="copy-amount-hint"
                    onChange={(event) => {
                      setAmountText(event.target.value);
                      setAmountError(null);
                    }}
                  />
                  {amountError ? <span className="field-error" role="alert">{amountError}</span> : null}
                  <span className="field-hint" id="copy-amount-hint">
                    {form === 'sold'
                      ? 'Filled in with your listed price. Change it if the card sold for a different amount, like an accepted offer.'
                      : card.sites.includes('eBay')
                        ? 'Changes the price on Deckflip and your storefront. Your eBay listing keeps its price until you change it on eBay.'
                        : 'Changes the price on Deckflip and your storefront.'}
                  </span>
                </div>
                <div className="detail-actions">
                  <button className="btn" type="button" disabled={saving} onClick={() => setForm(null)}>Cancel</button>
                  <button className={saving ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="submit" disabled={saving}>
                    {saving ? 'Saving…' : form === 'price' ? 'Save price' : 'Mark as sold'}
                  </button>
                </div>
              </form>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  );
}
