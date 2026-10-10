// Inventory screen: search and filter the user's cards (placeholder data for now)
import { useMemo, useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../GlobalComponents/PageHeader';

type PriceFilter = 'Any price' | 'Under $500' | '$500 and up';
type GameFilter = 'All games' | 'Magic: The Gathering' | 'One Piece' | 'Pokémon' | 'All games';
type StatusFilter = 'Any status' | 'Active' | 'Sold' | 'Draft';

interface CardItem {
  id: string;
  name: string;
  search: string;
  game: string;
  grade: string;
  value: number;
  status: string;
  sites: string[];
}

const CARDS: CardItem[] = [
  { id: 'luffy', name: 'Monkey D. Luffy Manga', search: 'Monkey D. Luffy Manga One Piece', game: 'One Piece', grade: 'PSA 10', value: 3180, status: 'Active', sites: ['eBay', 'TCGplayer'] },
  { id: 'lotus', name: 'Black Lotus', search: 'Black Lotus Magic: The Gathering', game: 'Magic: The Gathering', grade: 'BGS 8.5', value: 22400, status: 'Active', sites: ['eBay', 'CardMarket'] },
  { id: 'charizard', name: 'Charizard ex 199/165', search: 'Charizard ex 199/165 Pokémon', game: 'Pokémon', grade: 'PSA 9', value: 184, status: 'Active', sites: ['TCGplayer'] },
  { id: 'sol', name: 'Sol Ring · Alpha', search: 'Sol Ring Alpha Magic: The Gathering', game: 'Magic: The Gathering', grade: 'CGC 8', status: 'Active', value: 1240, sites: ['eBay', 'CardMarket'] },
];

export function Inventory() {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [price, setPrice] = useState<PriceFilter>('Any price');
  const [game, setGame] = useState<GameFilter>('All games');
  const [status, setStatus] = useState<StatusFilter>('Any status');
  const [grade, setGrade] = useState('All conditions');
  const [selected, setSelected] = useState('');

  const visible = useMemo(() => CARDS.filter((card) => {
    const cardName = card.search.toLowerCase();
    const cardGame = card.game.toLowerCase();
    const cardStatus = card.status.toLowerCase();
    const cardGrade = card.grade.toLowerCase();
    const matchesQuery = cardName.includes(query.trim().toLowerCase());
    const matchesGame = ((game.toLowerCase() === cardGame || game === 'All games') ? true : false);
    const matchesPrice = (price === 'Any price' || (price === 'Under $500') && (card.value < 500) || (price === '$500 and up') && (card.value >= 500)) ? true : false;
    const matchesStatus = ((status.toLowerCase() === cardStatus || status === 'Any status') ? true: false);
    const matchesGrade = ((grade === 'All conditions' || grade.toLowerCase() === cardGrade || (grade === 'Graded') && (cardGrade !== 'Raw')) ? true : false);
    return matchesQuery && matchesGame && matchesPrice && matchesStatus && matchesGrade;
  }), [query, price, game, status, grade]);

  useEffect(() => {
    // Use for inventory queries once the backend stuff is ready
  });

  return (
    <>
      <PageHeader
        title="Inventory management"
        subtitle="Review values, grading, and marketplace coverage across your collection."
      />
      <div className="card toolbar">
        <div className="search-row">
          <label className="search">
            <img src="/assets/search.svg" alt="" width={17} height={17} />
            <input
              type="search"
              placeholder="Search by card, set, or collector number…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd>⌘ K</kbd>
          </label>
          <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>
            <img src="/assets/plus.svg" alt="" width={16} height={16} />Add card
          </button>
        </div>
        <div className="filters">
          <div className="field">
            <label htmlFor="filter-price">Price</label>
            <select id="filter-price" value={price} onChange={(event) => setPrice(event.target.value as PriceFilter)}>
              <option>Any price</option>
              <option>Under $500</option>
              <option>$500 and up</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-status">Status</label>
            <select id="filter-status" value={status} onChange={(event) => setStatus(event.target.value as StatusFilter)}>
              <option>Any status</option>
              <option>Active</option>
              <option>Sold</option>
              <option>Draft</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-condition">Condition</label>
            <select id="filter-condition" value={grade} onChange={(event) => setGrade(event.target.value)}>
              <option>All conditions</option>
              <option>Graded</option>
              <option>Raw</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-game">Trading card game</label>
            <select id="filter-game" value={game} onChange={(event) => setGame(event.target.value as GameFilter)}>
              <option>All games</option>
              <option>Magic: The Gathering</option>
              <option>Pokémon</option>
              <option>One Piece</option>
            </select>
          </div>
        </div>
      </div>
      <section className="card table-card">
        <div className="summary">
          <span style={{ color: 'var(--text)', fontSize: 13, fontWeight: 700 }}>
            {visible.length} card{visible.length === 1 ? '' : 's'}
          </span>
          <span>↑ ↓ Navigate · Enter Open · Space Select</span>
        </div>
        <div className="table-head inventory-grid">
          <span>CARD</span><span>TCG</span><span>GRADE</span><span>CURRENT VALUE</span><span>STATUS</span><span>ACTIVE SITES</span><span></span>
        </div>
        {visible.map((card) => {
          const shown = visible.some((item) => item.id === card.id);
          return (
            <div
              key={card.id}
              className={selected === card.id ? 'table-row inventory-grid is-selected' : 'table-row inventory-grid'}
              tabIndex={0}
              hidden={!shown}
              onMouseEnter={() => setSelected(card.id)}
              onMouseLeave={() => setSelected('')}
              onKeyDown={(event) => {
                if (event.key === 'Enter') navigate('/editor');
                if (event.key === ' ') {
                  event.preventDefault();
                  setSelected(card.id);
                }
              }}
            >
              <div>
                <p className="cell-title">{card.name}</p>
                <p className="cell-sub">Collector inventory</p>
              </div>
              <span style={{ color: 'var(--muted)', fontSize: 12 }}>{card.game}</span>
              <span><span className="pill pill-cyan"><img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />{card.grade}</span></span>
              <span>${card.value.toLocaleString('en-US')}</span>
              <span><span className="pill pill-purple"><img src="/assets/dot-purple.svg" alt="" width={6} height={6} />{card.status}</span></span>
              <div className="sites">
                {card.sites.map((site) => (
                  <span className="pill" key={site}><img src="/assets/dot-muted.svg" alt="" width={6} height={6} />{site}</span>
                ))}
              </div>
              <img src="/assets/more-row.svg" alt="" width={18} height={18}/>
            </div>
          );
        })}
      </section>
    </>
  );
}
