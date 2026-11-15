// Drafts screen: lists the user's saved drafts from the backend, with publish and delete buttons
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { apiRequest } from '../../api/apiHelper';
import type { Draft } from '../../types/drafts';
import type { PricingCard } from '../../types/publisher';
import { errorMessage } from '../../util/errorHelpers';

// Shown for drafts without a card image (mock drafts, or cards TCGplayer has no image for)
const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

const DOTS = {
  amber: '/assets/dot-amber.svg',
  rose: '/assets/dot-rose.svg',
  green: '/assets/dot-green.svg',
};

export function Drafts() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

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
    navigate('/publisher', { state: { card } });
  }

  // Delete a draft on the backend, then remove it from the screen
  async function deleteDraft(draft: Draft) {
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

    // If the user leaves the page before the request finishes, don't update state
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <PageHeader
        title="Draft listings"
        subtitle="Finish saved listings and publish them to your connected marketplaces."
      />
      <div className="card draft-summary">
        <div className="count">
          <span className="pill pill-amber">
            <img src="/assets/dot-amber.svg" alt="" width={6} height={6} />
            <span>{drafts.length} unpublished</span>
          </span>
          Drafts are saved automatically for 30 days.
        </div>
        <button className="btn btn-primary" type="button" onClick={() => navigate('/scanner')}>
          <img src="/assets/plus.svg" alt="" width={16} height={16} />Add Card
        </button>
      </div>
      <div className="draft-list">
        {loading ? <p className="meta">Loading drafts…</p> : null}
        {error ? <p className="meta">Could not load drafts: {error}</p> : null}
        {!loading && !error && drafts.length === 0 ? <p className="meta">No drafts yet. Add a card to get started.</p> : null}
        {drafts.map((draft) => (
          <article className="card draft" key={draft.id}>
            <img className="card-art" src={draft.imageUrl ?? PLACEHOLDER_IMAGE} alt={`${draft.cardName} card`} />
            <div className="draft-body">
              <div className="badges">
                <span className="pill pill-amber">
                  <img src={DOTS.amber} alt="" width={6} height={6} />
                  Draft
                </span>
                {draft.gradingAuthority !== 'None' ? (
                  <span className="pill pill-green">
                    <img src={DOTS.green} alt="" width={6} height={6} />
                    {draft.gradingAuthority} {draft.grade}
                  </span>
                ) : null}
              </div>
              <h2>{draft.cardName} · {draft.setName} ({draft.cardNumber ?? 'No number'})</h2>
              <p className="meta">{draft.game} · {draft.printing} · {draft.language}</p>
              <p className="meta">{draft.gradingAuthority !== 'None' ? `Graded ${draft.gradingAuthority} ${draft.grade}` : draft.condition}</p>
            </div>
            <div className="draft-actions">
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
              <button
                className="btn btn-danger"
                type="button"
                disabled={deletingId === draft.id}
                onClick={() => deleteDraft(draft)}
              >
                <img src="/assets/trash.svg" alt="" width={16} height={16} />
                {deletingId === draft.id ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
