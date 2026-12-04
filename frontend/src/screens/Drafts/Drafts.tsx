// Drafts screen: lists the user's saved drafts from the backend, with publish and delete buttons.
// Cards that are already published are marked as such, and link to the Overview instead of the Publisher
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { EmptyState, Notice, SkeletonRows } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { apiRequest } from '../../api/apiHelper';
import type { Draft } from '../../types/drafts';
import type { Inventory } from '../../types/inventories';
import type { PricingCard } from '../../types/publisher';
import { errorMessage } from '../../util/errorHelpers';

// TCGplayer gives every printing of a card the same id, so a published card is matched by id and printing together
const publishedKey = (tcgplayerId: number, printing: string): string => `${tcgplayerId}|${printing}`;

// Shown for drafts without a card image (mock drafts, or cards TCGplayer has no image for)
const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

export function Drafts() {
  const navigate = useNavigate();
  const { toast, confirm } = useUi();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Cards the user has published, as publishedKey()s. Publishing only changes the inventory, not the drafts table
  const [published, setPublished] = useState<Set<string>>(new Set());

  const isPublished = (draft: Draft): boolean =>
    draft.tcgplayerId !== null && published.has(publishedKey(draft.tcgplayerId, draft.printing));
  const unpublished = drafts.filter((draft) => !isPublished(draft)).length;

  // Open Publisher with the draft's card. Publisher loads its prices and ranks the marketplaces
  function publishDraft(draft: Draft) {
    if (draft.tcgplayerId === null) return;
    const card: PricingCard = {
      game: draft.game,
      cardName: draft.cardName,
      setName: draft.setName,
      cardNumber: draft.cardNumber ?? '',
      printing: draft.printing,
      tcgplayerId: draft.tcgplayerId,
      cardsightId: draft.cardsightId,
    };
    navigate('/pricing', { state: { card } });
  }

  // Delete a draft on the backend, then remove it from the screen
  async function deleteDraft(draft: Draft) {
    const sure = await confirm({
      title: 'Delete this draft?',
      message: `"${draft.cardName}" will be removed from your drafts and your inventory. This can't be undone.`,
      confirmLabel: 'Delete draft',
      tone: 'danger',
    });
    if (!sure) return;

    setDeletingId(draft.id);

    try {
      await apiRequest(`/api/drafts/deleteDraft/${draft.id}`, 'DELETE');

      await apiRequest(
        '/api/inventory/remove', 
        'DELETE', 
        { 'Content-Type': 'application/json' }, 
        { cardId: draft.tcgplayerId }
      );

      setDrafts((items) => items.filter((item) => item.id !== draft.id));
      toast('Draft deleted.');
    }
    catch (err) {
      // Keep it on the screen, since it wasn't deleted
      toast(`Could not delete draft: ${errorMessage(err)}`);
    }
    finally {
      setDeletingId(null);
    }
  }

  // Load the logged-in user's drafts from the backend every time the page opens
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setLoading(true);

    apiRequest<Draft[]>('/api/drafts/getUserDrafts')
      .then((data) => {
        if (!cancelled) setDrafts(data);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Which cards are published. One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<Inventory>('/api/inventory/me')
      .then((inventory) => {
        if (cancelled) return;
        const keys = new Set<string>();
        inventory?.cardId?.forEach((id, i) => {
          if (inventory.status?.[i]?.toLowerCase() === 'published') keys.add(publishedKey(Number(id), inventory.printing?.[i] ?? ''));
        });
        setPublished(keys);
      })
      .catch(() => {
        // No inventory yet (404), or it failed to load: show every draft as unpublished, which is how the screen worked before
      });

    // If the user leaves the page before the request finishes, don't update state
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <>
      <PageHeader
        title="Draft listings"
        subtitle="Finish saved listings and publish them to your connected marketplaces."
      />
      <div className="card draft-summary">
        <div className="count">
          <span className="pill pill-amber">
            <span className="pill-dot" />
            {unpublished} unpublished
          </span>
          <span>Drafts are saved automatically for 30 days.</span>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>
          <Icon name="plus" size={16} />Add card
        </button>
      </div>
      <div className="draft-list" aria-busy={loading}>
        {loading ? <div className="card"><SkeletonRows count={3} label="Loading drafts" /></div> : null}
        {error ? (
          <Notice
            tone="error"
            title="Could not load drafts"
            action={<button className="btn btn-sm" type="button" onClick={() => setAttempt((n) => n + 1)}><Icon name="refresh" size={14} />Try again</button>}
          >
            {error}
          </Notice>
        ) : null}
        {!loading && !error && drafts.length === 0 ? (
          <div className="card">
            <EmptyState
              icon="file"
              title="No drafts yet"
              action={<button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}><Icon name="scan" size={16} />Scan a card</button>}
            >
              Scan or search for a card, and your saved listings will wait here until you publish them.
            </EmptyState>
          </div>
        ) : null}
        {drafts.map((draft, index) => (
          <article className="card draft" key={draft.id} style={{ '--i': Math.min(index, 10) } as React.CSSProperties}>
            <img className="card-art" src={draft.imageUrl ?? PLACEHOLDER_IMAGE} alt={`${draft.cardName} card`} loading="lazy" />
            <div className="draft-body">
              <div className="badges">
                {isPublished(draft) ? (
                  <span className="pill pill-green"><span className="pill-dot" />Published</span>
                ) : (
                  <span className="pill pill-amber"><span className="pill-dot" />Draft</span>
                )}
                {draft.gradingAuthority !== 'None' ? (
                  <span className="pill pill-cyan">{draft.gradingAuthority} {draft.grade}</span>
                ) : null}
              </div>
              <h2>{draft.cardName} · {draft.setName} ({draft.cardNumber ?? 'No number'})</h2>
              <p className="meta">{draft.game} · {draft.printing} · {draft.language}</p>
              <p className="meta">{draft.gradingAuthority !== 'None' ? `Graded ${draft.gradingAuthority} ${draft.grade}` : draft.condition}</p>
            </div>
            <div className="draft-actions">
              {isPublished(draft) ? (
                // Already published: the Publisher would only say it isn't a draft, so go where published cards are
                <button className="btn" type="button" onClick={() => navigate('/overview')}>
                  View in Overview
                </button>
              ) : (
                <button
                  className="btn btn-primary"
                  type="button"
                  // Publisher needs the exact card to look up its prices. Only mock drafts lack it
                  disabled={draft.tcgplayerId === null}
                  title={draft.tcgplayerId === null ? 'This draft has no exact card, so it has no prices' : undefined}
                  onClick={() => publishDraft(draft)}
                >
                  Publish listing
                </button>
              )}
              <button
                className={deletingId === draft.id ? 'btn btn-danger is-busy' : 'btn btn-danger'}
                type="button"
                disabled={deletingId === draft.id}
                onClick={() => deleteDraft(draft)}
              >
                {deletingId === draft.id ? null : <Icon name="trash" size={16} />}
                {deletingId === draft.id ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
