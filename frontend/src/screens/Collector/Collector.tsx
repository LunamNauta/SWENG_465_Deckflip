// Collector screen: pick Pokémon or Magic, then a set. Each set shows how many cards you own, like 40/151.
// Opening a set lists every card. Plus adds a Near Mint copy to inventory. A finished set is marked complete.
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { getPriceRecommendation } from '../../api/marketApi';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import type { SetCard, SetProgress } from '../../types/cards';
import type { Game } from '../../types/drafts';
import type { Inventory } from '../../types/inventories';
import type { PriceRecommendation } from '../../types/market';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

const GAMES: { value: Game; label: string; image: string }[] = [
  { value: 'Pokemon', label: 'Pokémon Trading Card Game', image: '/assets/pokemon-tcg-logo.svg' },
  { value: 'Magic', label: 'Magic: The Gathering', image: '/assets/magic-tcg-logo.svg' },
];

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');
const isComplete = (owned: number, total: number): boolean => total > 0 && owned >= total;

function printingOf(card: SetCard): string {
  return card.printings.find((name) => name.toLowerCase() === 'normal') ?? card.printings[0] ?? 'Normal';
}

function ebayListingsUrl(card: SetCard): string {
  const search = [card.cardName, card.setName, card.cardNumber].filter(Boolean).join(' ');
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(search)}`;
}

export function Collector() {
  const { toast } = useUi();
  const [game, setGame] = useState<Game>('Pokemon');
  const [sets, setSets] = useState<SetProgress[]>([]);
  const [setsStatus, setSetsStatus] = useState<'loading' | 'idle' | 'error'>('loading');
  const [setQuery, setSetQuery] = useState('');
  const [setName, setSetName] = useState('');
  const [cards, setCards] = useState<SetCard[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [ownedIds, setOwnedIds] = useState<number[]>([]);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [prices, setPrices] = useState<PriceRecommendation | null>(null);
  const [priceStatus, setPriceStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [priceError, setPriceError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<Inventory>('/api/inventory/me')
      .then((inventory) => {
        if (!cancelled) setOwnedIds(inventory.cardId ?? []);
      })
      .catch((err: unknown) => {
        if (cancelled || isNoInventory(errorMessage(err))) return;
        toast(`Could not load your inventory: ${errorMessage(err)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [toast]);

  useEffect(() => {
    let cancelled = false;
    setSetsStatus('loading');
    apiRequest<SetProgress[]>(`/api/cards/set-progress?${new URLSearchParams({ game })}`)
      .then((list) => {
        if (cancelled) return;
        setSets(Array.isArray(list) ? list : []);
        setSetsStatus('idle');
      })
      .catch(() => {
        if (cancelled) return;
        setSets([]);
        setSetsStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [game]);

  useEffect(() => {
    if (!setName) {
      setCards([]);
      setSelectedId(null);
      setStatus('idle');
      setError(null);
      return;
    }
    let cancelled = false;
    setCards([]);
    setSelectedId(null);
    setStatus('loading');
    apiRequest<SetCard[]>(`/api/cards/in-set?${new URLSearchParams({ game, set: setName })}`)
      .then((list) => {
        if (cancelled) return;
        setCards(Array.isArray(list) ? list : []);
        setError(null);
        setStatus('idle');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setCards([]);
        setError(errorMessage(err));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [game, setName]);

  const selected = cards.find((card) => card.tcgplayerId === selectedId) ?? null;

  useEffect(() => {
    if (!selected) {
      setPrices(null);
      setPriceError(null);
      setPriceStatus('idle');
      return;
    }
    let cancelled = false;
    setPrices(null);
    setPriceError(null);
    setPriceStatus('loading');
    getPriceRecommendation({
      game: selected.game,
      cardName: selected.cardName,
      setName: selected.setName,
      cardNumber: selected.cardNumber ?? '',
      printing: printingOf(selected),
      tcgplayerId: selected.tcgplayerId,
      cardsightId: null,
    })
      .then((result) => {
        if (!cancelled) {
          setPrices(result);
          setPriceStatus('idle');
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPriceError(errorMessage(err));
          setPriceStatus('error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);

  const ownedCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const id of ownedIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [ownedIds]);

  const visibleSets = useMemo(() => {
    const needle = setQuery.trim().toLowerCase();
    if (!needle) return sets;
    return sets.filter((set) => set.setName.toLowerCase().includes(needle));
  }, [sets, setQuery]);

  const openSet = sets.find((set) => set.setName === setName);
  const collected = cards.filter((card) => (ownedCounts.get(card.tcgplayerId) ?? 0) > 0).length;
  const complete = status === 'idle' && isComplete(collected, cards.length);

  function changeGame(next: Game) {
    setGame(next);
    setSetName('');
    setSetQuery('');
    setSets([]);
    setCards([]);
    setSelectedId(null);
  }

  async function addCard(card: SetCard) {
    const alreadyOwned = ownedIds.includes(card.tcgplayerId);
    setAddingId(card.tcgplayerId);
    try {
      await apiRequest('/api/inventory/add', 'PUT', { 'Content-Type': 'application/json' }, {
        cardId: card.tcgplayerId,
        cardName: card.cardName,
        setName: card.setName,
        cardNumber: card.cardNumber ?? '',
        printing: printingOf(card),
        cardImage: card.imageUrl ? largeImage(card.imageUrl) : '',
        game: card.game,
        grade: 'Near Mint',
        price: null,
        cardStatus: 'Draft',
        sites: [],
      });
      setOwnedIds((current) => [...current, card.tcgplayerId]);
      if (!alreadyOwned) {
        setSets((current) => current.map((set) => (
          set.setName === card.setName ? { ...set, owned: set.owned + 1 } : set
        )));
      }
      const nextCollected = collected + (alreadyOwned ? 0 : 1);
      toast(isComplete(nextCollected, cards.length)
        ? `Complete set. Added the last ${card.cardName}.`
        : `Added ${card.cardName} to your inventory.`);
    }
    catch (err) {
      toast(`Could not add card: ${errorMessage(err)}`);
    }
    finally {
      setAddingId(null);
    }
  }

  let message: string | null = null;
  if (setName && status === 'loading' && cards.length === 0) message = 'Loading the set…';
  else if (setName && status === 'error') message = error ?? 'Could not load that set.';
  else if (setName && cards.length === 0 && status === 'idle') message = 'No cards found in that set.';
  else if (!setName && setsStatus === 'loading') message = 'Loading sets…';
  else if (!setName && setsStatus === 'error') message = 'Could not load sets.';
  else if (!setName && visibleSets.length === 0) message = 'No sets match that search.';

  return (
    <>
      <PageHeader
        title="Collector"
        subtitle="Choose a game, then a set. Each set shows how many of its cards you already have."
      />
      <section className="card search-panel">
        <div className="game-picks" role="group" aria-label="Trading card game">
          {GAMES.map((option) => (
            <button
              key={option.value}
              type="button"
              className={game === option.value ? 'game-pick is-on' : 'game-pick'}
              aria-label={option.label}
              aria-pressed={game === option.value}
              onClick={() => changeGame(option.value)}
            >
              <img src={option.image} alt="" />
            </button>
          ))}
        </div>

        {setName ? (
          <div className="collector-set-head">
            <button className="btn" type="button" onClick={() => setSetName('')}>All sets</button>
            <div>
              <p className="cell-title">{setName}</p>
              <p className="collector-progress">
                <strong>{status === 'idle' ? collected : (openSet?.owned ?? 0)}</strong>
                /{status === 'idle' ? cards.length : (openSet?.total ?? 0)}
              </p>
            </div>
            {complete ? <span className="pill pill-green">Complete set</span> : null}
          </div>
        ) : (
          <label className="search">
            <img src="/assets/search.svg" alt="" width={17} height={17} />
            <input
              type="search"
              placeholder="Find a set…"
              value={setQuery}
              onChange={(event) => setSetQuery(event.target.value)}
            />
          </label>
        )}

        {complete ? <p className="collector-complete">Complete set. Every card in {setName} is in your inventory.</p> : null}
        {message ? <p className="catalog-note">{message}</p> : null}

        {!setName ? (
          <ul className="collector-sets">
            {visibleSets.map((set) => (
              <li key={set.setName}>
                <button type="button" className="collector-set" onClick={() => { setStatus('loading'); setCards([]); setSetName(set.setName); }}>
                  <span className="cell-title">{set.setName}</span>
                  <span className="collector-score">{set.owned}/{set.total}</span>
                  {isComplete(set.owned, set.total) ? <span className="pill pill-green">Complete set</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            {selected ? (
              <article className="collector-detail">
                <img src={selected.imageUrl ? largeImage(selected.imageUrl) : PLACEHOLDER_IMAGE} alt="" />
                <div>
                  <div className="collector-detail-head">
                    <p className="cell-title">{selected.cardName}</p>
                    <button className="btn" type="button" onClick={() => setSelectedId(null)}>Close</button>
                  </div>
                  <p className="cell-sub">
                    {selected.setName}
                    {selected.cardNumber ? ` · #${selected.cardNumber}` : ''}
                    {selected.variant ? ` · ${selected.variant}` : ''}
                  </p>
                  <p className="cell-sub">
                    {selected.rarity ?? 'Rarity unknown'} · {printingOf(selected)}
                    {(ownedCounts.get(selected.tcgplayerId) ?? 0) > 0
                      ? ` · ${ownedCounts.get(selected.tcgplayerId)} in inventory`
                      : ' · Not collected'}
                  </p>
                  {priceStatus === 'loading' ? <p className="catalog-note">Loading prices…</p> : null}
                  {priceStatus === 'error' ? <p className="catalog-note">{priceError}</p> : null}
                  {prices ? (
                    <dl className="collector-prices">
                      <div><dt>Recommended</dt><dd>{money(prices.price)}</dd></div>
                      <div><dt>TCGplayer market</dt><dd>{prices.tcgplayer?.marketPrice == null ? '—' : money(prices.tcgplayer.marketPrice)}</dd></div>
                      <div><dt>Lowest listing</dt><dd>{prices.tcgplayer?.lowPrice == null ? '—' : money(prices.tcgplayer.lowPrice)}</dd></div>
                      <div><dt>Median listing</dt><dd>{prices.tcgplayer?.medianPrice == null ? '—' : money(prices.tcgplayer.medianPrice)}</dd></div>
                      <div><dt>eBay auctions</dt><dd>{prices.ebay?.marketPrice == null ? (prices.ebayMiss?.message ?? '—') : money(prices.ebay.marketPrice)}</dd></div>
                    </dl>
                  ) : null}
                  <div className="collector-buy">
                    <a
                      className="btn"
                      href={prices?.tcgplayer?.card.url ?? `https://www.tcgplayer.com/product/${selected.tcgplayerId}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      TCGplayer listings
                    </a>
                    <a
                      className="btn"
                      href={prices?.ebay?.card.url ?? ebayListingsUrl(selected)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      eBay listings
                    </a>
                  </div>
                </div>
              </article>
            ) : null}
            <ul className="catalog-results">
              {cards.map((card) => {
                const copies = ownedCounts.get(card.tcgplayerId) ?? 0;
                const adding = addingId === card.tcgplayerId;
                const open = card.tcgplayerId === selectedId;
                return (
                  <li key={card.tcgplayerId} className={copies > 0 ? 'catalog-hit is-owned' : 'catalog-hit'}>
                    <button
                      type="button"
                      className={open ? 'collector-card is-open' : 'collector-card'}
                      onClick={() => setSelectedId(open ? null : card.tcgplayerId)}
                    >
                      <img src={card.imageUrl ?? PLACEHOLDER_IMAGE} alt="" />
                      <span className="catalog-hit-copy">
                        <span className="cell-title">{card.cardName}</span>
                        <span className="cell-sub">
                          {card.cardNumber ? `#${card.cardNumber}` : 'No number'}
                          {card.variant ? ` · ${card.variant}` : ''}
                        </span>
                        <span className="cell-sub">{copies > 0 ? `${copies} in inventory` : 'Not collected'}</span>
                      </span>
                    </button>
                    <button
                      className="btn btn-primary collector-add"
                      type="button"
                      aria-label={`Add ${card.cardName}`}
                      disabled={adding}
                      onClick={() => addCard(card)}
                    >
                      <img src="/assets/plus.svg" alt="" width={12} height={12} />
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </>
  );
}
