// Editor screen: the form for a card's details. The card is picked from TCGplayer's catalog (name -> set -> number),
// then saved as a draft or sent to Pricing
import { useCallback, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { apiRequest } from '../../api/apiHelper';
import type { CardSet, CardVersion } from '../../types/cards';
import type { Condition, DraftInput, Game, GradingAuthority } from '../../types/drafts';
import type { ScannedCard } from '../../types/scanner';
import { errorMessage } from '../../util/errorHelpers';
import { SearchField } from './components/SearchField';

//-------------
// Form options
//-------------

const CONDITIONS: Condition[] = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Heavily Played', 'Damaged'];
// The card catalog only has English Pokemon cards so far (Pokemon Japan isn't imported yet), so Japanese is Magic only
const LANGUAGES: Record<Game, string[]> = {
  Pokemon: ['English'],
  Magic: ['English', 'Japanese'],
};
const GRADING_AUTHORITIES: GradingAuthority[] = ['None', 'PSA', 'BGS', 'CGC'];

// What the number, printing and tcgplayerId go back to when the picked card is cleared
const NO_VERSION = { cardNumber: '', tcgplayerId: null, printing: 'Normal' } satisfies Partial<DraftInput>;

const EMPTY_CARD: DraftInput = {
  game: 'Pokemon',
  cardName: '',
  setName: '',
  ...NO_VERSION,
  cardsightId: null,
  condition: 'Near Mint',
  language: 'English',
  gradingAuthority: 'None',
  grade: '',
  certNumber: '',
};

//-----------------
// Helper functions
//-----------------

// How a version shows in the number field, e.g. '223/197' or '342 · Borderless'
function versionLabel(version: CardVersion): string {
  return [version.cardNumber ?? 'No number', version.variant].filter(Boolean).join(' · ');
}

// The printings the card comes in. TCGplayer hasn't priced some cards (e.g. Alpha's Black Lotus), so those get 'Normal'
function printingsOf(version: CardVersion): string[] {
  return version.printings.length > 0 ? version.printings : ['Normal'];
}

// The card Scanner sent with navigate('/editor', { state: { scan } }), or null if it was typed in
function readScan(state: unknown): ScannedCard | null {
  if (typeof state !== 'object' || state === null || !('scan' in state)) return null;
  const scan = state.scan as ScannedCard | null;
  return scan && typeof scan.cardsightId === 'string' && typeof scan.cardName === 'string' ? scan : null;
}

// Lowercase letters and digits only. Sets also drop a code prefix and the word 'Set' ('SWSH07: Evolving Skies', 'Base Set')
const simplify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const simplifySet = (set: string) => simplify(set.slice(set.indexOf(':') + 1).replace(/\bset\b/gi, ''));
const simplifyNumber = (number: string) => simplify(number.split('/')[0] ?? '').replace(/^0+(?=\d)/, '');

// True if the card picked in the form is the one that was scanned, so CardSight's id belongs to it.
// CardSight and TCGplayer write sets and numbers differently ('Base' vs 'Base Set', '4' vs '4/102')
function matchesScan(card: DraftInput, scan: ScannedCard): boolean {
  if (scan.game !== null && scan.game !== card.game) return false;
  if (simplify(card.cardName) !== simplify(scan.cardName)) return false;
  if (scan.setName && card.setName) {
    const picked = simplifySet(card.setName);
    const scanned = simplifySet(scan.setName);
    if (!picked.includes(scanned) && !scanned.includes(picked)) return false;
  }
  return !scan.cardNumber || !card.cardNumber || simplifyNumber(card.cardNumber) === simplifyNumber(scan.cardNumber);
}

// TCGplayer's 400px wide image instead of the 200px one, so the preview isn't blurry
function largeImage(imageUrl: string): string {
  return imageUrl.replace('_200w.', '_400w.');
}

//-------
// Screen
//-------

export function Editor() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useUi();
  // Only re-read when the history entry changes
  const scan = useMemo(() => readScan(location.state), [location.state]);
  // A scan picks the game. The user still picks the exact card below, since drafts need TCGplayer's id
  const [card, setCard] = useState<DraftInput>(() => ({ ...EMPTY_CARD, game: scan?.game ?? EMPTY_CARD.game }));
  const [picked, setPicked] = useState<CardVersion | null>(null); // The exact card picked in the number field
  const [saving, setSaving] = useState(false);

  // Update one field of the card, keeping the rest
  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    setCard((current) => ({ ...current, [field]: value }));
  }

  // Each card field depends on the ones before it (game -> name -> set -> number), so changing one clears the rest
  function changeGame(game: Game) {
    setPicked(null);
    setCard((current) => ({
      ...current,
      game,
      cardName: '',
      setName: '',
      ...NO_VERSION,
      // e.g. Magic -> Pokemon while Japanese is picked: Pokemon only has English
      language: LANGUAGES[game].includes(current.language) ? current.language : 'English',
    }));
  }

  function pickName(cardName: string) {
    setPicked(null);
    setCard((current) => ({ ...current, cardName, setName: '', ...NO_VERSION }));
  }

  function pickSet(setName: string) {
    setPicked(null);
    setCard((current) => ({ ...current, setName, ...NO_VERSION }));
  }

  function pickVersion(version: CardVersion | null) {
    setPicked(version);
    setCard((current) => (version === null ? { ...current, ...NO_VERSION } : {
      ...current,
      cardNumber: version.cardNumber ?? '',
      tcgplayerId: version.tcgplayerId,
      printing: printingsOf(version)[0] ?? 'Normal',
    }));
  }

  // Options for each card field, from the card catalog. useCallback so a field only searches again when the fields
  // it depends on change
  const searchNames = useCallback(
    (text: string) => apiRequest<string[]>(`/api/cards/names?${new URLSearchParams({ game: card.game, q: text })}`),
    [card.game]
  );

  const searchSets = useCallback(
    (text: string) => apiRequest<CardSet[]>(`/api/cards/sets?${new URLSearchParams({ game: card.game, name: card.cardName, q: text })}`),
    [card.game, card.cardName]
  );

  // A set only has a few versions of a card, so get them all and filter by what's typed here
  const searchVersions = useCallback(async (text: string) => {
    const versions = await apiRequest<CardVersion[]>(
      `/api/cards/versions?${new URLSearchParams({ game: card.game, name: card.cardName, set: card.setName })}`
    );
    const typed = text.toLowerCase();
    return versions.filter((version) => `${versionLabel(version)} ${version.rarity ?? ''}`.toLowerCase().includes(typed));
  }, [card.game, card.cardName, card.setName]);

  const isGraded = card.gradingAuthority !== 'None';

  // What gets saved and priced. CardSight's id is only kept while the picked card is the scanned one
  const cardToSend: DraftInput = { ...card, cardsightId: scan && matchesScan(card, scan) ? scan.cardsightId : null };

  // Send the card to the backend to save it as a draft
  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);

    try {
      await apiRequest('/api/drafts/addDraft', 'POST', { 'Content-Type': 'application/json' }, cardToSend);
      toast('Draft saved.');
      setCard(EMPTY_CARD);
      setPicked(null);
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
          <div className="art-frame">
            {picked?.imageUrl
              ? <img className="is-card" src={largeImage(picked.imageUrl)} alt={picked.fullName} />
              : <img src="/assets/card-luffy.png" alt="Card preview" />}
          </div>
          <div className="spec"><span>Card</span><strong>{card.cardName || '—'}</strong></div>
          <div className="spec"><span>Game System</span><strong>{card.game}</strong></div>
          <div className="spec"><span>Set / Number</span><strong>{[card.setName, picked ? versionLabel(picked) : ''].filter(Boolean).join(' · ') || '—'}</strong></div>
          <div className="spec"><span>Printing</span><strong>{picked ? card.printing : '—'}</strong></div>
          <div className="spec"><span>Condition</span><strong>{isGraded ? `${card.gradingAuthority} ${card.grade}`.trim() : card.condition}</strong></div>
        </section>
        <form className="panel" onSubmit={save}>
          <h2 className="lg">Card Identification</h2>
          <p className="hint" style={{ margin: 0 }}>Pick each field from its list. Only cards sold on TCGplayer can be saved.</p>
          {scan ? (
            <p className="hint" style={{ margin: 0 }}>
              Scanned: <strong>{[scan.cardName, scan.setName, scan.cardNumber && `#${scan.cardNumber}`].filter(Boolean).join(' · ')}</strong>
            </p>
          ) : null}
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
              {/* A new key empties a field, so each one starts over when a field before it changes */}
              <SearchField
                key={card.game}
                label="CARD NAME"
                placeholder="e.g. Charizard ex"
                minLength={2}
                search={searchNames}
                optionKey={(name) => name}
                optionText={(name) => name}
                renderOption={(name) => name}
                onPick={pickName}
                onClear={() => pickName('')}
              />
            </div>
            <div className="row-2">
              <SearchField
                key={`${card.game}|${card.cardName}`}
                label="EXPANSION SET"
                placeholder={card.cardName ? 'e.g. Obsidian Flames' : 'Pick a card name first'}
                disabled={card.cardName === ''}
                search={searchSets}
                optionKey={(set) => set.setName}
                optionText={(set) => set.setName}
                renderOption={(set) => (
                  <span>
                    {set.setName}
                    <small>{[set.setCode, `${set.versions} version${set.versions === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</small>
                  </span>
                )}
                onPick={(set) => pickSet(set.setName)}
                onClear={() => pickSet('')}
              />
              <SearchField
                key={`${card.game}|${card.cardName}|${card.setName}`}
                label="CARD NUMBER"
                placeholder={card.setName ? 'e.g. 125/197' : 'Pick a set first'}
                disabled={card.setName === ''}
                search={searchVersions}
                optionKey={(version) => version.tcgplayerId}
                optionText={versionLabel}
                renderOption={(version) => (
                  <>
                    {version.imageUrl ? <img src={version.imageUrl} alt="" loading="lazy" /> : null}
                    <span>{versionLabel(version)}<small>{version.rarity ?? 'Unknown rarity'}</small></span>
                  </>
                )}
                onPick={pickVersion}
                onClear={() => pickVersion(null)}
              />
            </div>
            <label className="field">PRINTING
              <span className="select-wrap">
                <select value={picked ? card.printing : ''} disabled={picked === null} onChange={(event) => update('printing', event.target.value)}>
                  {picked === null
                    ? <option value="">Pick the exact card first</option>
                    : printingsOf(picked).map((printing) => <option key={printing}>{printing}</option>)}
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
                    {LANGUAGES[card.game].map((language) => <option key={language}>{language}</option>)}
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
            {/* Strict: nothing can be saved or priced until an exact card is picked */}
            <div className="group">
              <button className="btn" type="submit" disabled={saving || picked === null}>{saving ? 'Saving…' : 'Save Draft'}</button>
              <button className="btn btn-primary" type="button" disabled={picked === null} onClick={() => navigate('/pricing', { state: { card: cardToSend } })}>
                Proceed to Pricing
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
