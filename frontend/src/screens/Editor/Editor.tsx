// Editor screen: the form for a card's details. Saves it as a draft or sends it to Pricing
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { useUi } from '../../GlobalComponents/UiContext';
import { apiRequest } from '../../api/apiHelper';
import type { Condition, DraftInput, Game, GradingAuthority } from '../../types/drafts';
import { errorMessage } from '../../util/errorHelpers';

//-------------
// Form options
//-------------

// Printings TCGplayer uses for each game. Same card, different printing = different price
const PRINTINGS: Record<Game, string[]> = {
  Pokemon: ['Normal', 'Holofoil', 'Reverse Holofoil', '1st Edition', '1st Edition Holofoil', 'Unlimited', 'Unlimited Holofoil'],
  Magic: ['Normal', 'Foil'],
};

const CONDITIONS: Condition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
const LANGUAGES = ['English', 'Japanese'];
const GRADING_AUTHORITIES: GradingAuthority[] = ['None', 'PSA', 'BGS', 'CGC'];

const EMPTY_CARD: DraftInput = {
  game: 'Pokemon',
  cardName: '',
  setName: '',
  cardNumber: '',
  printing: 'Normal',
  condition: 'Near Mint',
  language: 'English',
  gradingAuthority: 'None',
  grade: '',
  certNumber: '',
};

//-------
// Screen
//-------

export function Editor() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const [card, setCard] = useState<DraftInput>(EMPTY_CARD);
  const [saving, setSaving] = useState(false);

  // Update one field of the card, keeping the rest
  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    setCard((current) => ({ ...current, [field]: value }));
  }

  // Switching games resets printing, since each game has different printings
  function changeGame(game: Game) {
    setCard((current) => ({ ...current, game, printing: 'Normal' }));
  }

  const isGraded = card.gradingAuthority !== 'None';

  // Send the card to the backend to save it as a draft
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);

    try {
      await apiRequest('/api/drafts/addDraft', 'POST', card);
      toast('Draft saved.');
      setCard(EMPTY_CARD);
      navigate('/drafts');
    }
    catch (err) {
      // Stay on the form so the user can fix the problem and try again
      toast(`Could not save draft: ${errorMessage(err)}`);
    }
    finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Card Attribute Editor"
        subtitle="Enter the card's details so we can find the exact card and price it accurately."
      />
      <div className="editor">
        <section className="panel">
          <h2>Card Identification Preview</h2>
          <div className="art-frame"><img src="/assets/card-luffy.png" alt="Card preview" /></div>
          <div className="spec"><span>Card</span><strong>{card.cardName || '—'}</strong></div>
          <div className="spec"><span>Game System</span><strong>{card.game}</strong></div>
          <div className="spec"><span>Set / Number</span><strong>{[card.setName, card.cardNumber].filter(Boolean).join(' · ') || '—'}</strong></div>
          <div className="spec"><span>Printing</span><strong>{card.printing}</strong></div>
          <div className="spec"><span>Condition</span><strong>{isGraded ? `${card.gradingAuthority} ${card.grade}`.trim() : card.condition}</strong></div>
        </section>
        <form className="panel" onSubmit={save}>
          <h2 className="lg">Card Identification</h2>
          <div className="stack">
            <div className="row-2">
              <label className="field">GAME
                <span className="select-wrap">
                  <select value={card.game} onChange={(event) => changeGame(event.target.value as Game)}>
                    <option value="Pokemon">Pokemon</option>
                    <option value="Magic">Magic: The Gathering</option>
                  </select>
                  <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
                </span>
              </label>
              <label className="field">CARD NAME
                <input
                  required
                  placeholder="e.g. Charizard ex"
                  value={card.cardName}
                  onChange={(event) => update('cardName', event.target.value)}
                />
              </label>
            </div>
            <div className="row-2">
              {/* TODO: turn into a dropdown filled from the backend (TCGAPI's free /v1/games/{slug}/sets) */}
              <label className="field">EXPANSION SET
                <input
                  required
                  placeholder="e.g. Obsidian Flames"
                  value={card.setName}
                  onChange={(event) => update('setName', event.target.value)}
                />
              </label>
              <label className="field">CARD NUMBER
                <input
                  required
                  placeholder="e.g. 125/197"
                  value={card.cardNumber}
                  onChange={(event) => update('cardNumber', event.target.value)}
                />
              </label>
            </div>
            <label className="field">PRINTING
              <span className="select-wrap">
                <select value={card.printing} onChange={(event) => update('printing', event.target.value)}>
                  {PRINTINGS[card.game].map((printing) => <option key={printing}>{printing}</option>)}
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
          </div>

          <h2 className="lg">Physical &amp; Grading Attributes</h2>
          <div className="stack">
            <div className="row-2">
              <label className="field">CONDITION
                <span className="select-wrap">
                  <select value={card.condition} onChange={(event) => update('condition', event.target.value as Condition)}>
                    {CONDITIONS.map((condition) => <option key={condition}>{condition}</option>)}
                  </select>
                  <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
                </span>
              </label>
              <label className="field">CARD LANGUAGE
                <span className="select-wrap">
                  <select value={card.language} onChange={(event) => update('language', event.target.value)}>
                    {LANGUAGES.map((language) => <option key={language}>{language}</option>)}
                  </select>
                  <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
                </span>
              </label>
            </div>
            <label className="field">GRADING AUTHORITY
              <span className="select-wrap">
                <select value={card.gradingAuthority} onChange={(event) => update('gradingAuthority', event.target.value as GradingAuthority)}>
                  {GRADING_AUTHORITIES.map((authority) => (
                    <option key={authority} value={authority}>{authority === 'None' ? 'Not graded' : authority}</option>
                  ))}
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
            {/* Only graded cards have a grade and certificate number */}
            {isGraded ? (
              <div className="row-2">
                <label className="field">CERTIFIED GRADE
                  <input
                    required
                    placeholder="e.g. 10"
                    value={card.grade}
                    onChange={(event) => update('grade', event.target.value)}
                  />
                </label>
                <label className="field">CERTIFICATE SERIAL NUMBER
                  <input
                    placeholder="e.g. 9284710492"
                    value={card.certNumber}
                    onChange={(event) => update('certNumber', event.target.value)}
                  />
                </label>
              </div>
            ) : null}
          </div>
          <div className="form-actions">
            <button className="btn btn-danger" type="button" onClick={() => navigate('/drafts')}>Discard Draft</button>
            <div className="group">
              <button className="btn" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Draft'}</button>
              <button className="btn btn-primary" type="button" onClick={() => navigate('/pricing', { state: { card } })}>Proceed to Pricing</button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
