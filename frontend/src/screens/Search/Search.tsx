// Search screen: look up cards in the TCGplayer catalog, see the current price, and save a copy to inventory
import { useEffect, useState } from 'react';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { largeImage } from '../../util/cardImage';
import type { CatalogCard, CatalogPrintingPrice, CatalogSearch } from '../../types/cards';
import type { DraftInput, Game } from '../../types/drafts';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';

const GAMES: { value: Game; label: string; image: string }[] = [
  { value: 'Pokemon', label: 'Pokémon Trading Card Game', image: '/assets/pokemon-tcg-logo.svg' },
  { value: 'Magic', label: 'Magic: The Gathering', image: '/assets/magic-tcg-logo.svg' },
];

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

function printingOptions(card: CatalogCard): string[] {
  const names = [...card.printings];
  for (const price of card.prices) {
    if (!names.some((name) => name.toLowerCase() === price.printing.toLowerCase())) {
      names.push(price.printing);
    }
  }
  return names.length > 0 ? names : ['Normal'];
}

function defaultPrinting(card: CatalogCard): string {
  const options = printingOptions(card);
  return options.find((name) => name.toLowerCase() === 'normal') ?? options[0] ?? 'Normal';
}

function priceFor(card: CatalogCard, printing: string): CatalogPrintingPrice | undefined {
  const wanted = printing.trim().toLowerCase();
  return card.prices.find((price) => price.printing.trim().toLowerCase() === wanted) ?? card.prices[0];
}

export function Search() {
  const { toast } = useUi();
  const [game, setGame] = useState<Game>('Pokemon');
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [setName, setSetName] = useState('');
  const [sets, setSets] = useState<string[]>([]);
  const [cards, setCards] = useState<CatalogCard[]>([]);
  const [livePrices, setLivePrices] = useState(true);
  const [status, setStatus] = useState<'idle' | 'loading' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [printings, setPrintings] = useState<Record<number, string>>({});
  const [addingId, setAddingId] = useState<number | null>(null);
  const [justAdded, setJustAdded] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);

  const typed = query.trim();
  const showingPopular = debounced.length < 2;

  // The set list is the whole game, so choosing a set never replaces or drops what was typed
  useEffect(() => {
    let cancelled = false;
    apiRequest<string[]>(`/api/cards/set-list?${new URLSearchParams({ game })}`)
      .then((names) => {
        if (!cancelled) setSets(names);
      })
      .catch(() => {
        if (!cancelled) setSets([]);
      });
    return () => {
      cancelled = true;
    };
  }, [game]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(typed), 300);
    return () => window.clearTimeout(timer);
  }, [typed]);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    const params = new URLSearchParams({ game });
    if (debounced.length >= 2) params.set('q', debounced);
    if (setName) params.set('set', setName);
    apiRequest<CatalogSearch>(`/api/cards/catalog?${params}`)
      .then((result) => {
        if (cancelled) return;
        setCards(result.cards);
        setLivePrices(result.livePrices);
        setError(null);
        setStatus('idle');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(errorMessage(err));
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [game, debounced, setName, attempt]);

  function changeGame(next: Game) {
    setGame(next);
    setSetName('');
    setSets([]);
    setCards([]);
  }

  async function addCard(card: CatalogCard) {
    const printing = printings[card.tcgplayerId] ?? defaultPrinting(card);
    const body = {
      cardId: card.tcgplayerId,
      cardName: card.cardName,
      setName: card.setName,
      cardNumber: card.cardNumber ?? '',
      printing,
      cardImage: card.imageUrl ? largeImage(card.imageUrl) : '',
      game: card.game,
      grade: 'Near Mint',
      price: null,
      cardStatus: 'Draft',
      sites: [] as string[],
  };
    /*const body: DraftInput = {
      game: card.game,
      cardName: card.cardName,
      setName: card.setName,
      cardNumber: card.cardNumber ?? '',
      printing,
      tcgplayerId: card.tcgplayerId,
      cardsightId: null,
      condition: 'Near Mint',
      language: 'English',
      gradingAuthority: 'None',
      grade: '',
      certNumber: '',
    };
    */
    setAddingId(card.tcgplayerId);
    try {
      await apiRequest('/api/inventory/add', 'PUT', { 'Content-Type': 'application/json' }, body);
      toast(`Added ${card.cardName} to your inventory.`);
      setJustAdded(card.tcgplayerId);
      window.setTimeout(() => setJustAdded((current) => (current === card.tcgplayerId ? null : current)), 2200);
    }
    catch (err) {
      toast(`Could not add card: ${errorMessage(err)}`);
    }
    finally {
      setAddingId(null);
    }
  }

  const searching = status === 'loading' && cards.length === 0;

  return (
    <>
      <PageHeader
        title="Search"
        subtitle="Look up a card, check the current TCGplayer price, and add a Near Mint English copy to your inventory."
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
              {game === option.value ? <span className="game-check"><Icon name="check" size={14} /></span> : null}
            </button>
          ))}
        </div>
        <div className="search-tools">
          <label className="search">
            <Icon name="search" size={17} />
            <input
              type="search"
              aria-label="Search the card catalog"
              placeholder="Charizard, Obsidian Flames, 4/102…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <div className="field">
            <label htmlFor="catalog-set">Set</label>
            <select
              id="catalog-set"
              value={setName}
              onChange={(event) => setSetName(event.target.value)}
              disabled={sets.length === 0}
            >
              <option value="">All sets</option>
              {sets.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
        </div>
        {showingPopular && status !== 'error' ? (
          <p className="catalog-note">Popular cards from the newest printings. Type a name, set, or number to search for something else.</p>
        ) : null}
        {!livePrices && status !== 'error' && cards.length > 0 ? (
          <Notice tone="warning">Live prices are unavailable right now. You can still add a card.</Notice>
        ) : null}
        {status === 'error' ? (
          <Notice
            tone="error"
            title="Search failed"
            action={<button className="btn btn-sm" type="button" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
          >
            {error ?? 'Something went wrong.'}
          </Notice>
        ) : null}
        {searching ? (
          <ul className="catalog-results" role="status" aria-label="Searching">
            {Array.from({ length: 6 }, (_, index) => (
              <li className="catalog-hit" key={index} aria-hidden="true">
                <Skeleton width={52} height={72} />
                <div className="catalog-hit-copy skeleton-lines">
                  <Skeleton width="60%" height={14} />
                  <Skeleton width="40%" height={11} />
                  <Skeleton width="30%" height={14} />
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {!searching && status !== 'error' && cards.length === 0 ? (
          <EmptyState icon="search" title={showingPopular ? 'No popular cards found' : 'No cards match that search'}>
            {showingPopular ? 'Try again in a moment.' : 'Check the spelling, or try a set name or collector number.'}
          </EmptyState>
        ) : null}
        <ul className="catalog-results" aria-busy={status === 'loading'}>
          {cards.map((card, index) => {
            const options = printingOptions(card);
            const printing = printings[card.tcgplayerId] ?? defaultPrinting(card);
            const price = priceFor(card, printing);
            const adding = addingId === card.tcgplayerId;
            const added = justAdded === card.tcgplayerId;
            return (
              <li key={card.tcgplayerId} className="catalog-hit" style={{ '--i': Math.min(index, 11) } as React.CSSProperties}>
                <img src={card.imageUrl ?? PLACEHOLDER_IMAGE} alt="" loading="lazy" />
                <div className="catalog-hit-copy">
                  <p className="cell-title">{card.cardName}</p>
                  <p className="cell-sub">
                    {card.setName}{card.cardNumber ? ` · ${card.cardNumber}` : ''}{card.variant ? ` · ${card.variant}` : ''}
                  </p>
                  {options.length > 1 ? (
                    <label className="catalog-printing">
                      <span>Printing</span>
                      <select
                        value={printing}
                        onChange={(event) => setPrintings((current) => ({ ...current, [card.tcgplayerId]: event.target.value }))}
                      >
                        {options.map((name) => <option key={name} value={name}>{name}</option>)}
                      </select>
                    </label>
                  ) : (
                    <p className="cell-sub">{printing}</p>
                  )}
                  <p className="catalog-price">
                    {price?.marketPrice != null ? (
                      <>
                        <strong>{money(price.marketPrice)}</strong>
                        <span>{price.lowPrice != null ? `Low ${money(price.lowPrice)}` : 'Market'}</span>
                      </>
                    ) : (
                      <span>{livePrices ? 'No current price' : 'Price unavailable'}</span>
                    )}
                  </p>
                </div>
                <button
                  className={adding ? 'btn btn-primary btn-sm is-busy' : added ? 'btn btn-sm is-done' : 'btn btn-primary btn-sm'}
                  type="button"
                  disabled={adding}
                  aria-label={`Add ${card.cardName} to inventory`}
                  onClick={() => addCard(card)}
                >
                  {adding ? 'Adding…' : added ? <><Icon name="check" size={14} />Added</> : <><Icon name="plus" size={14} />Add</>}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </>
  );
}
