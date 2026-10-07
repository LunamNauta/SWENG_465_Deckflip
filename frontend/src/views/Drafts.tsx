import { useEffect, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';
import { authFetch } from '../api';

// A draft as the backend sends it (see to_draft_response in backend/src/drafts/drafts.controller.ts)
interface Draft {
  id: number;
  game: 'Pokemon' | 'Magic';
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
  tcgplayerId: number | null;
  condition: string;
  language: string;
  gradingAuthority: string; // 'None' when the card isn't graded
  grade: string | null;
  certNumber: string | null;
}

// Placeholder until drafts have a real card image from the TCGplayer lookup
const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

const DOTS = {
  amber: '/assets/dot-amber.svg',
  rose: '/assets/dot-rose.svg',
  green: '/assets/dot-green.svg',
};

export function Drafts() {
  const { view, open, toast } = useWorkspace();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Delete a draft on the backend, then remove it from the screen
  async function deleteDraft(draft: Draft) {
    // Deleting is permanent now, so double check first
    if (!window.confirm(`Delete the draft for ${draft.cardName}? This can't be undone.`)) return;

    setDeletingId(draft.id);
    try {
      await authFetch(`/api/drafts/deleteDraft/${draft.id}`, { method: 'DELETE' });
      setDrafts((items) => items.filter((item) => item.id !== draft.id));
      toast('Draft deleted.');
    }
    catch (err) {
      // Keep it on the screen, since it wasn't deleted
      toast(`Could not delete draft: ${(err as Error).message}`);
    }
    finally {
      setDeletingId(null);
    }
  }

  // Load the logged-in user's drafts from the backend every time the page opens.
  // Every page stays mounted (App.tsx only hides inactive ones), so this has to watch
  // view instead of only running once, or a draft saved in the Editor won't show up
  useEffect(() => {
    if (view !== 'drafts') return;

    let cancelled = false;
    setError(null);

    authFetch<Draft[]>('/api/drafts/getUserDrafts')
      .then((data) => {
        if (!cancelled) setDrafts(data);
      })
      .catch((err: Error) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // If the user leaves the page before the request finishes, don't update state
    return () => {
      cancelled = true;
    };
  }, [view]);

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
        <button className="btn btn-primary" type="button" onClick={() => open('scanner')}>
          <img src="/assets/plus.svg" alt="" width={16} height={16} />Add Card
        </button>
      </div>
      <div className="draft-list">
        {loading ? <p className="meta">Loading drafts…</p> : null}
        {error ? <p className="meta">Could not load drafts: {error}</p> : null}
        {!loading && !error && drafts.length === 0 ? <p className="meta">No drafts yet. Add a card to get started.</p> : null}
        {drafts.map((draft) => (
          <article className="card draft" key={draft.id}>
            <img className="card-art" src={PLACEHOLDER_IMAGE} alt={`${draft.cardName} card`} />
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
              <h2>{draft.cardName} · {draft.setName} ({draft.cardNumber})</h2>
              <p className="meta">{draft.game} · {draft.printing} · {draft.language}</p>
              <p className="meta">{draft.gradingAuthority !== 'None' ? `Graded ${draft.gradingAuthority} ${draft.grade}` : draft.condition}</p>
            </div>
            <div className="draft-actions">
              <button className="btn btn-primary" type="button" onClick={() => open('publisher')}>Publish listing</button>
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
