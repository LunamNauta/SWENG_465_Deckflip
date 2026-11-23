// Overview screen: the cards the user has published, with totals. Reads the same inventory as the Inventory screen
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { ShareStorefront } from '../../components/ShareStorefront';
import { readSessionUser } from '../../auth/session';
import { storefrontPath } from '../../util/storefronts';
import { money } from '../../util/formatHelpers';
import { apiRequest } from '../../api/apiHelper';
import { errorMessage } from '../../util/errorHelpers';
import type { Inventory as InventoryRecord } from '../../types/inventories';

interface PublishedCard {
  cardId: string;
  name: string;
  setName: string;
  cardNumber: string;
  grade: string;
  value: number;
  sites: string[];
}

// The Editor stores a graded card's grade as e.g. 'PSA 10', and a raw card's grade as its condition ('Near Mint')
const GRADING_AUTHORITIES = ['PSA', 'BGS', 'CGC'];
const isGraded = (grade: string): boolean =>
  GRADING_AUTHORITIES.some((authority) => grade.startsWith(`${authority} `));

// The backend stores the status in lowercase ('draft', 'published')
const isPublished = (status: string | undefined): boolean => status?.toLowerCase() === 'published';

// GET /api/inventory/me answers 404 with this message until the user has saved their first card. That's an empty list, not an error
const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');

export function Overview() {
  const navigate = useNavigate();
  const account = readSessionUser(); // For the link to your own storefront
  const [cards, setCards] = useState<PublishedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<InventoryRecord>('/api/inventory/me')
      .then((inventory) => {
        if (cancelled) return;
        const published: PublishedCard[] = [];
        inventory?.cardId?.forEach((_, i) => {
          if (!isPublished(inventory.status?.[i])) return;
          published.push({
            cardId: String(inventory.cardId?.[i] ?? ''),
            name: inventory.cardName?.[i] ?? '',
            setName: inventory.setName?.[i] ?? '',
            cardNumber: inventory.cardNumber?.[i] ?? '',
            grade: inventory.grade?.[i] ?? '',
            value: inventory.value?.[i] ?? 0,
            sites: inventory.sites?.[i] ?? [],
          });
        });
        setCards(published);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = errorMessage(err);
        if (!isNoInventory(message)) setLoadError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stats = useMemo(() => {
    const totalValue = cards.reduce((sum, card) => sum + card.value, 0);
    const storefronts = new Set(cards.flatMap((card) => card.sites)).size;
    const graded = cards.filter((card) => isGraded(card.grade)).length;
    return { totalValue, storefronts, graded, raw: cards.length - graded };
  }, [cards]);

  return (
    <>
      <PageHeader
        title="Overview"
        subtitle="The cards you have published and the marketplaces they are on."
      />
      {account ? (
        <section className="card share-strip">
          <div>
            <p className="kpi-label">Your storefront</p>
            <p className="share-strip-copy">Anyone with the link can see the cards you've published, even without an account.</p>
          </div>
          <div className="share-strip-actions">
            <button className="btn" type="button" onClick={() => navigate(storefrontPath(account.username))}>View storefront</button>
            <ShareStorefront username={account.username} label="Share my storefront" />
          </div>
        </section>
      ) : null}
      <div className="kpi-row">
        <article className="card kpi">
          <div className="kpi-label">Published Cards <img className="kpi-dot" src="/assets/dot-active.svg" alt="" width={8} height={8} /></div>
          <strong>{cards.length} Published</strong>
          <span>Across {stats.storefronts} storefront{stats.storefronts === 1 ? '' : 's'}</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Total Published Value <img className="kpi-dot" src="/assets/dot-sales.svg" alt="" width={8} height={8} /></div>
          <strong>{money(stats.totalValue)}</strong>
          <span>Combined value of published cards</span>
        </article>
        <article className="card kpi">
          <div className="kpi-label">Graded Cards <img className="kpi-dot" src="/assets/dot-payouts.svg" alt="" width={8} height={8} /></div>
          <strong>{stats.graded} Graded</strong>
          <span>{stats.raw} raw</span>
        </article>
      </div>
      <section className="card table-card">
        <div className="table-toolbar">
          <span style={{ color: 'var(--text)', fontSize: 14, fontWeight: 700 }}>
            {loading ? 'Loading published cards…' : 'Published cards'}
          </span>
          <span>Press Enter to open a card's price history</span>
        </div>
        {loadError ? <p className="trend-empty">Could not load inventory: {loadError}</p> : null}
        {!loading && !loadError && cards.length === 0 ? (
          <p className="trend-empty" style={{ padding: '16px' }}>No published cards yet. Publish a card from your inventory and it will show up here.</p>
        ) : null}
        {cards.length > 0 ? (
          <div className="table-head orders-grid">
            <span>CARD / CARD ID</span><span>SET</span><span>PUBLISHED ON</span><span>PRICE</span><span>STATUS</span><span>CONDITION</span><span className="right">ACTIONS</span>
          </div>
        ) : null}
        {cards.map((card, index) => (
          <div
            key={`${card.cardId}-${index}`} // The same card can be in the inventory twice
            className="table-row orders-grid"
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter') navigate(`/inventory/${card.cardId}`);
            }}
          >
            <div>
              <p className="cell-title">{card.name}</p>
              <p className="cell-sub">#{card.cardId}</p>
            </div>
            <div>
              <p className="cell-title" style={{ fontWeight: 400 }}>{card.setName}</p>
              <p className="cell-sub">{card.cardNumber}</p>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: 13 }}>
              {card.sites.length > 0 ? card.sites.join(', ') : '—'}
            </span>
            <span className="money">{money(card.value)}</span>
            <span><span className="pill pill-green">Published</span></span>
            <span>
              <span className="pill pill-cyan">
                <img src="/assets/dot-cyan.svg" alt="" width={6} height={6} />
                {card.grade || 'Ungraded'}
              </span>
            </span>
            <span className="end">
              <button className="btn" type="button" onClick={() => navigate(`/inventory/${card.cardId}`)}>Edit Price / View History</button>
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
