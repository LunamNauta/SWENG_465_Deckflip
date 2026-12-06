// Overview screen: the cards the user has published, with totals. Reads the same inventory as the Inventory screen
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { EmptyState, Notice, Skeleton, SkeletonRows } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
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

function Kpi({ label, icon, tone, loading, value, note, index }: {
  label: string;
  icon: IconName;
  tone: 'purple' | 'green' | 'cyan';
  loading: boolean;
  value: string;
  note: string;
  index: number;
}) {
  return (
    <article className="card kpi" style={{ '--i': index } as React.CSSProperties}>
      <div className="kpi-label">
        <span>{label}</span>
        <span className={`kpi-icon tone-${tone}`}><Icon name={icon} size={16} /></span>
      </div>
      {loading ? <Skeleton width={110} height={30} /> : <strong>{value}</strong>}
      {loading ? <Skeleton width={150} height={11} /> : <span>{note}</span>}
    </article>
  );
}

export function Overview() {
  const navigate = useNavigate();
  const account = readSessionUser(); // For the link to your own storefront
  const [cards, setCards] = useState<PublishedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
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
  }, [attempt]);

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
        <Kpi
          index={0}
          label="Published cards"
          icon="check-circle"
          tone="purple"
          loading={loading}
          value={`${cards.length} Published`}
          note={`Across ${stats.storefronts} storefront${stats.storefronts === 1 ? '' : 's'}`}
        />
        <Kpi
          index={1}
          label="Total published value"
          icon="trend-up"
          tone="green"
          loading={loading}
          value={money(stats.totalValue)}
          note="Combined value of published cards"
        />
        <Kpi
          index={2}
          label="Graded cards"
          icon="shield"
          tone="cyan"
          loading={loading}
          value={`${stats.graded} Graded`}
          note={`${stats.raw} raw`}
        />
      </div>

      <section className="card dlist-card" aria-busy={loading}>
        <div className="dlist-toolbar">
          <h2>Published cards</h2>
          <span>{loading ? 'Loading…' : 'Press Enter on a row to open its price history'}</span>
        </div>

        {loading ? <SkeletonRows label="Loading published cards" /> : null}

        {loadError ? (
          <div className="dlist-pad">
            <Notice
              tone="error"
              title="Could not load your inventory"
              action={<button className="btn btn-sm" type="button" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
            >
              {loadError}
            </Notice>
          </div>
        ) : null}

        {!loading && !loadError && cards.length === 0 ? (
          <EmptyState
            icon="home"
            title="Nothing published yet"
            action={<button className="btn btn-primary" type="button" onClick={() => navigate('/inventory')}>Go to inventory</button>}
          >
            Publish a card from your inventory and it will show up here with its marketplaces and price.
          </EmptyState>
        ) : null}

        {cards.length > 0 ? (
          <ul className="dlist dlist-overview">
            <li className="dlist-head" aria-hidden="true">
              <span className="c-main">Card / card ID</span>
              <span className="c-set">Set</span>
              <span className="c-sites">Published on</span>
              <span className="c-price">Price</span>
              <span className="c-status">Status</span>
              <span className="c-grade">Condition</span>
              <span className="c-action" />
            </li>
            {cards.map((card, index) => (
              <li
                key={`${card.cardId}-${index}`} // The same card can be in the inventory twice
                className="dlist-row is-link"
                style={{ '--i': Math.min(index, 12) } as React.CSSProperties}
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && event.target === event.currentTarget) navigate(`/inventory/${card.cardId}`);
                }}
              >
                <div className="c-main">
                  <p className="cell-title">{card.name}</p>
                  <p className="cell-sub">#{card.cardId}</p>
                </div>
                <div className="c-set">
                  <p className="cell-title is-regular">{card.setName}</p>
                  <p className="cell-sub">{card.cardNumber}</p>
                </div>
                <span className="c-sites cell-muted">{card.sites.length > 0 ? card.sites.join(', ') : '—'}</span>
                <span className="c-price money">{money(card.value)}</span>
                <span className="c-status"><span className="pill pill-green"><span className="pill-dot" />Published</span></span>
                <span className="c-grade">
                  <span className="pill pill-cyan">{card.grade || 'Ungraded'}</span>
                </span>
                <span className="c-action">
                  <button className="btn btn-sm" type="button" onClick={() => navigate(`/inventory/${card.cardId}`)}>
                    Price history<Icon name="chevron-right" size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}
