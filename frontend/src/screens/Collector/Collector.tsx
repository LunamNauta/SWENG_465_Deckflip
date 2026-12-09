// Collector screen: pick Pokémon or Magic, then a set. Each set shows how many cards you own, like 40/151.
// Opening a set lists every card. Add puts a Near Mint copy in your inventory. A finished set is marked complete.
import { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { getPriceRecommendation } from '../../api/marketApi';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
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

type CardFilter = 'all' | 'missing' | 'owned';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');
const isEmpty = (owned: number, total: number): boolean => owned === 0 && total > 0;
const isComplete = (owned: number, total: number): boolean => total > 0 && owned >= total;
const percent = (owned: number, total: number): number => (total > 0 ? Math.min(100, Math.round((owned / total) * 100)) : 0);

function printingOf(card: SetCard): string {
  return card.printings.find((name) => name.toLowerCase() === 'normal') ?? card.printings[0] ?? 'Normal';
}

function ebayListingsUrl(card: SetCard): string {
  const search = [card.cardName, card.setName, card.cardNumber].filter(Boolean).join(' ');
  return `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(search)}`;
}

function Progress({ owned, total, label }: { owned: number; total: number; label: string }) {
  return (
    <div className={isComplete(owned, total) ? 'progress is-full' : 'progress'} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(owned, total)}>
      <span style={{ width: `${percent(owned, total)}%` }} />
    </div>
  );
}

export function Collector() {
  const { toast } = useUi();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [game, setGame] = useState<Game>('Pokemon');
  const [sets, setSets] = useState<SetProgress[]>([]);
  const [setsStatus, setSetsStatus] = useState<'loading' | 'idle' | 'error'>('loading');
  const [setsAttempt, setSetsAttempt] = useState(0);
  const [setQuery, setSetQuery] = useState('');
  const [setName, setSetName] = useState('');
  const [cards, setCards] = useState<SetCard[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [cardsAttempt, setCardsAttempt] = useState(0);
  const [filter, setFilter] = useState<CardFilter>('all');
  const [ownedIds, setOwnedIds] = useState<number[]>([]);
  const [addingId, setAddingId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [prices, setPrices] = useState<PriceRecommendation | null>(null);
  const [priceStatus, setPriceStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [priceError, setPriceError] = useState<string | null>(null);
  const [priceAttempt, setPriceAttempt] = useState(0);
  // On by default: the list opens on the sets the user has cards from. "Show Empty Sets" brings back the rest
  const [filterEmpty, setEmptyFilter] = useState(true);

  // What you already own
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

  // The sets of the chosen game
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
  }, [game, setsAttempt]);

  // The cards of the open set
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
  }, [game, setName, cardsAttempt]);

  const selected = cards.find((card) => card.tcgplayerId === selectedId) ?? null;

  // Prices for the card in the detail dialog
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
    // The card object changes when the set reloads; its id is what the prices belong to
  }, [selected?.tcgplayerId, priceAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show the card dialog while a card is picked
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (selected && !dialog.open) dialog.showModal();
    if (!selected && dialog.open) dialog.close();
  }, [selected]);

  const ownedCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const id of ownedIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    return counts;
  }, [ownedIds]);

  const visibleSets = useMemo(() => {
    const needle = setQuery.trim().toLowerCase();
    return sets.filter((set) => {
      if (filterEmpty && isEmpty(set.owned, set.total)) return false;
      if (needle && !set.setName.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [sets, setQuery, filterEmpty]);

  const openSet = sets.find((set) => set.setName === setName);
  const collected = cards.filter((card) => (ownedCounts.get(card.tcgplayerId) ?? 0) > 0).length;
  const missing = cards.length - collected;
  const ready = status === 'idle';
  const complete = ready && isComplete(collected, cards.length);
  const empty = isEmpty(collected, cards.length);
  const shownCollected = ready ? collected : (openSet?.owned ?? 0);
  const shownTotal = ready ? cards.length : (openSet?.total ?? 0);

  const visibleCards = useMemo(() => cards.filter((card) => {
    const copies = ownedCounts.get(card.tcgplayerId) ?? 0;
    return filter === 'all' || (filter === 'owned' ? copies > 0 : copies === 0);
  }), [cards, ownedCounts, filter]);

  function changeGame(next: Game) {
    if (next === game) return;
    setGame(next);
    setSetName('');
    setSetQuery('');
    setSets([]);
    setCards([]);
    setSelectedId(null);
    setFilter('all');
  }

  function openSetByName(name: string) {
    setStatus('loading');
    setCards([]);
    setFilter('all');
    setSetName(name);
  }

  async function addCard(card: SetCard) {
    if (addingId !== null) return;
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
        : `Added ${card.cardName} to your inventory.`, 'success');
    }
    catch (err) {
      toast(`Could not add card: ${errorMessage(err)}`, 'error');
    }
    finally {
      setAddingId(null);
    }
  }

  // A function, not a component, so the button keeps its identity (and focus) when the screen re-renders
  function addButton(card: SetCard, wide = false) {
    const copies = ownedCounts.get(card.tcgplayerId) ?? 0;
    const adding = addingId === card.tcgplayerId;
    const className = [
      'btn',
      copies > 0 ? '' : 'btn-primary',
      wide ? 'btn-lg' : 'btn-sm',
      adding ? 'is-busy' : '',
    ].filter(Boolean).join(' ');
    return (
      <button
        className={className}
        type="button"
        aria-label={`${copies > 0 ? 'Add another copy of' : 'Add'} ${card.cardName} to your inventory`}
        disabled={addingId !== null}
        onClick={() => void addCard(card)}
      >
        {adding ? 'Adding…' : <><Icon name="plus" size={14} />{copies > 0 ? 'Add another' : 'Add'}</>}
      </button>
    );
  }

  return (
    <>
      <PageHeader
        title="Collector"
        subtitle="Choose a game, then a set. Each set shows how many of its cards you already have."
      />
      
      <section className="card search-panel">

        <div style={{alignContent: 'right'}}><button
          className='btn btn-primary btn-sm'
          type="button"
          aria-label={`Show or hide empty sets`}
          onClick={() => (filterEmpty ? setEmptyFilter(false) : setEmptyFilter(true))}
          >
          { filterEmpty ? <><Icon name="eye-off" size={14} />Show Empty Sets</> : <><Icon name="eye" size={14} />Hide Empty Sets</>}
        </button></div>
        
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
              {game === option.value ? <span className="game-check"><Icon name="check" size={14} /></span> : null}
            </button>
          ))}
        </div>


        {!setName ? (
          <>
            <label className="search">
              <Icon name="search" size={17} />
              <input
                type="search"
                aria-label="Find a set"
                placeholder="Find a set…"
                value={setQuery}
                onChange={(event) => setSetQuery(event.target.value)}
              />
            </label>
            

            {setsStatus === 'loading' ? (
              <ul className="set-grid" role="status" aria-label="Loading sets">
                {Array.from({ length: 6 }, (_, index) => (
                  <li key={index} className="set-card is-skeleton" aria-hidden="true">
                    <Skeleton width="60%" height={15} />
                    <Skeleton width="30%" height={12} />
                    <Skeleton width="100%" height={8} round />
                  </li>
                ))}
              </ul>
            ) : null}

            {setsStatus === 'error' ? (
              <Notice
                tone="error"
                title="Could not load sets"
                action={<button className="btn btn-sm" type="button" onClick={() => setSetsAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
              >
                Check your connection and try again.
              </Notice>
            ) : null}

            {/* With empty sets hidden, a user who owns no cards from this game sees nothing. Say so, instead of "no sets" */}
            {setsStatus === 'idle' && visibleSets.length === 0 ? (
              setQuery.trim() ? (
                <EmptyState
                  icon="layers"
                  title="No sets match"
                  action={<button className="btn" type="button" onClick={() => setSetQuery('')}>Clear search</button>}
                >
                  Try a different name.
                </EmptyState>
              ) : filterEmpty && sets.length > 0 ? (
                <EmptyState
                  icon="layers"
                  title="No sets with your cards yet"
                  action={<button className="btn" type="button" onClick={() => setEmptyFilter(false)}>Show all sets</button>}
                >
                  Sets you own cards from show here. Show all sets to start collecting one.
                </EmptyState>
              ) : (
                <EmptyState icon="layers" title="No sets yet">
                  There are no sets for this game to show.
                </EmptyState>
              )
            ) : null}

            {setsStatus === 'idle' && visibleSets.length > 0 ? (
              <ul className="set-grid">
                {visibleSets.map((set, index) => {
                  const done = isComplete(set.owned, set.total);
                  return (
                    <li key={set.setName} style={{ '--i': Math.min(index, 12) } as React.CSSProperties}>
                      <button type="button" className={done ? 'set-card is-complete' : 'set-card'} onClick={() => openSetByName(set.setName)}>
                        <span className="set-card-top">
                          <span className="cell-title">{set.setName}</span>
                          {done ? <span className="pill pill-green"><Icon name="check" size={12} />Complete</span> : null}
                        </span>
                        <span className="set-card-score">
                          <strong>{set.owned}</strong>/{set.total} <span>cards</span>
                        </span>
                        <Progress owned={set.owned} total={set.total} label={`${set.setName}: ${set.owned} of ${set.total} cards`} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </>
        ) : (
          <>
            <div className="set-head">
              <button className="btn btn-sm" type="button" onClick={() => setSetName('')}>
                <Icon name="arrow-left" size={14} />All sets
              </button>
              {complete ? <span className="pill pill-green"><Icon name="check" size={12} />Complete set</span> : null}
            </div>
            <div className="set-summary">
              <h2>{setName}</h2>
              <p className="set-card-score">
                <strong>{shownCollected}</strong>/{shownTotal} <span>collected · {percent(shownCollected, shownTotal)}%</span>
              </p>
              <Progress owned={shownCollected} total={shownTotal} label={`${setName}: ${shownCollected} of ${shownTotal} cards`} />
            </div>

            {complete ? (
              <Notice tone="success" title="Complete set">Every card in {setName} is in your inventory.</Notice>
            ) : null}

            {status === 'error' ? (
              <Notice
                tone="error"
                title="Could not load that set"
                action={<button className="btn btn-sm" type="button" onClick={() => setCardsAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
              >
                {error ?? 'Something went wrong.'}
              </Notice>
            ) : null}

            {status === 'loading' ? (
              <ul className="card-grid-tiles" role="status" aria-label="Loading the set">
                {Array.from({ length: 8 }, (_, index) => (
                  <li key={index} className="tile is-skeleton" aria-hidden="true">
                    <Skeleton width="100%" height={0} />
                    <Skeleton width="70%" height={13} />
                    <Skeleton width="40%" height={11} />
                  </li>
                ))}
              </ul>
            ) : null}

            {ready && cards.length === 0 ? (
              <EmptyState icon="layers" title="No cards found">That set has no cards to show.</EmptyState>
            ) : null}

            {ready && cards.length > 0 ? (
              <>
                <div className="segmented" role="group" aria-label="Show cards">
                  {([['all', 'All', cards.length], ['missing', 'Missing', missing], ['owned', 'Owned', collected]] as const).map(([value, label, count]) => (
                    <button key={value} type="button" className={filter === value ? 'is-on' : ''} aria-pressed={filter === value} onClick={() => setFilter(value)}>
                      {label}<span>{count}</span>
                    </button>
                  ))}
                </div>

                {visibleCards.length === 0 ? (
                  <EmptyState
                    icon={filter === 'missing' ? 'check-circle' : 'box'}
                    title={filter === 'missing' ? 'Nothing missing' : 'Nothing owned yet'}
                    action={<button className="btn" type="button" onClick={() => setFilter('all')}>Show all cards</button>}
                  >
                    {filter === 'missing' ? 'You have every card in this set.' : 'Add a card and it shows up here.'}
                  </EmptyState>
                ) : (
                  <ul className="card-grid-tiles">
                    {visibleCards.map((card, index) => {
                      const copies = ownedCounts.get(card.tcgplayerId) ?? 0;
                      return (
                        <li
                          key={card.tcgplayerId}
                          className={copies > 0 ? 'tile is-owned' : 'tile'}
                          style={{ '--i': Math.min(index, 12) } as React.CSSProperties}
                        >
                          <button
                            type="button"
                            className="tile-open"
                            aria-label={`${card.cardName}${card.cardNumber ? `, number ${card.cardNumber}` : ''}, ${copies > 0 ? `${copies} in inventory` : 'not collected'}. Open details`}
                            onClick={() => setSelectedId(card.tcgplayerId)}
                          >
                            <span className="tile-art">
                              <img src={card.imageUrl ?? PLACEHOLDER_IMAGE} alt="" loading="lazy" />
                              {copies > 0 ? (
                                <span className="tile-badge"><Icon name="check" size={12} />{copies > 1 ? `×${copies}` : 'Owned'}</span>
                              ) : null}
                            </span>
                            <span className="cell-title">{card.cardName}</span>
                            <span className="cell-sub">
                              {card.cardNumber ? `#${card.cardNumber}` : 'No number'}
                              {card.variant ? ` · ${card.variant}` : ''}
                            </span>
                          </button>
                          <div className="tile-foot">{addButton(card)}</div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            ) : null}
          </>
        )}
      </section>

      <dialog
        ref={dialogRef}
        className="collector-dialog"
        aria-labelledby="collector-title"
        onClose={() => setSelectedId(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        {selected ? (
          <>
            <div className="collector-dialog-head">
              <div>
                <h2 id="collector-title">{selected.cardName}</h2>
                <p className="cell-sub">
                  {selected.setName}
                  {selected.cardNumber ? ` · #${selected.cardNumber}` : ''}
                  {selected.variant ? ` · ${selected.variant}` : ''}
                </p>
              </div>
              <button className="icon-btn" type="button" aria-label="Close" onClick={() => dialogRef.current?.close()}>
                <Icon name="x" size={18} />
              </button>
            </div>
            <div className="collector-dialog-body">
              <img className="collector-art" src={selected.imageUrl ? largeImage(selected.imageUrl) : PLACEHOLDER_IMAGE} alt={`${selected.cardName} card`} />
              <div className="collector-info">
                <p className="collector-facts">
                  <span className="pill">{selected.rarity ?? 'Rarity unknown'}</span>
                  <span className="pill">{printingOf(selected)}</span>
                  {(ownedCounts.get(selected.tcgplayerId) ?? 0) > 0
                    ? <span className="pill pill-green"><Icon name="check" size={12} />{ownedCounts.get(selected.tcgplayerId)} in inventory</span>
                    : <span className="pill pill-amber">Not collected</span>}
                </p>

                {priceStatus === 'loading' ? (
                  <div className="price-list" role="status" aria-label="Loading prices">
                    {Array.from({ length: 5 }, (_, index) => (
                      <div key={index} className="price-row"><Skeleton width={96} height={12} /><Skeleton width={56} height={14} /></div>
                    ))}
                  </div>
                ) : null}

                {priceStatus === 'error' ? (
                  <Notice
                    tone="warning"
                    title="Prices unavailable"
                    action={<button className="btn btn-sm" type="button" onClick={() => setPriceAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Retry</button>}
                  >
                    {priceError}
                  </Notice>
                ) : null}

                {prices ? (
                  <dl className="price-list">
                    <div className="price-row is-lead"><dt>Recommended</dt><dd>{money(prices.price)}</dd></div>
                    <div className="price-row"><dt>TCGplayer market</dt><dd>{prices.tcgplayer?.marketPrice == null ? '—' : money(prices.tcgplayer.marketPrice)}</dd></div>
                    <div className="price-row"><dt>Lowest listing</dt><dd>{prices.tcgplayer?.lowPrice == null ? '—' : money(prices.tcgplayer.lowPrice)}</dd></div>
                    <div className="price-row"><dt>Median listing</dt><dd>{prices.tcgplayer?.medianPrice == null ? '—' : money(prices.tcgplayer.medianPrice)}</dd></div>
                    <div className="price-row"><dt>eBay auctions</dt><dd>{prices.ebay?.marketPrice == null ? (prices.ebayMiss?.message ?? '—') : money(prices.ebay.marketPrice)}</dd></div>
                  </dl>
                ) : null}

                <div className="collector-buy">
                  <a
                    className="btn"
                    href={prices?.tcgplayer?.card.url ?? `https://www.tcgplayer.com/product/${selected.tcgplayerId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    TCGplayer listings<Icon name="external" size={14} /><span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <a
                    className="btn"
                    href={prices?.ebay?.card.url ?? ebayListingsUrl(selected)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    eBay listings<Icon name="external" size={14} /><span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </div>
              </div>
            </div>
            <div className="collector-dialog-foot">
              <button className="btn" type="button" onClick={() => dialogRef.current?.close()}>Close</button>
              {addButton(selected, true)}
            </div>
          </>
        ) : null}
      </dialog>
    </>
  );
}
