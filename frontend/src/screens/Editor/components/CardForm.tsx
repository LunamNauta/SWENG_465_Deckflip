// The fields for one card: which exact card it is (name, set and number, filled in any order, each only suggesting what
// fits the others), then its condition and grading. Used on its own for a typed-in or single scanned card, and once per
// card inside the list of scanned cards. It changes the card through onChange, so the Editor holds every card's state
import { useCallback } from 'react';
import { Notice } from '../../../components/Feedback';
import { apiRequest } from '../../../api/apiHelper';
import type { CardSet, CardVersion } from '../../../types/cards';
import type { Condition, Game, GradingAuthority, DraftInput } from '../../../types/drafts';
import {
  CONDITIONS, GRADING_AUTHORITIES, LANGUAGES, changeGame, isGraded, pickName, pickSet, pickVersion, printingsOf, setField, versionLabel,
} from '../../../util/scanEntries';
import type { EditorEntry } from '../../../util/scanEntries';
import { SearchField } from './SearchField';

interface CardFormProps {
  entry: EditorEntry;
  onChange: (change: (entry: EditorEntry) => EditorEntry) => void;
}

export function CardForm({ entry, onChange }: CardFormProps) {
  const { card, picked, scan, fill } = entry;
  const graded = isGraded(entry);

  // Options for each card field, from the card catalog, narrowed by whatever the other fields have picked.
  // useCallback so a field only searches again when those other fields change
  const searchNames = useCallback((text: string) => {
    const params = new URLSearchParams({ game: card.game });
    if (text) params.set('q', text);
    if (card.setName) params.set('set', card.setName);
    return apiRequest<string[]>(`/api/cards/names?${params}`);
  }, [card.game, card.setName]);

  const searchSets = useCallback((text: string) => {
    const params = new URLSearchParams({ game: card.game });
    if (card.cardName) params.set('name', card.cardName);
    if (text) params.set('q', text);
    return apiRequest<CardSet[]>(`/api/cards/sets?${params}`);
  }, [card.game, card.cardName]);

  const searchVersions = useCallback(async (text: string) => {
    const params = new URLSearchParams({ game: card.game });
    if (card.cardName) params.set('name', card.cardName);
    if (card.setName) params.set('set', card.setName);

    // With a name and set picked there are only a few versions, so get them all and filter here,
    // which also matches the variant and rarity ('borderless', 'secret rare'). Otherwise search by number
    if (card.cardName && card.setName) {
      const versions = await apiRequest<CardVersion[]>(`/api/cards/versions?${params}`);
      const typed = text.toLowerCase();
      return versions.filter((version) => `${versionLabel(version)} ${version.rarity ?? ''}`.toLowerCase().includes(typed));
    }
    if (text) params.set('q', text);
    return apiRequest<CardVersion[]>(`/api/cards/versions?${params}`);
  }, [card.game, card.cardName, card.setName]);

  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    onChange((current) => setField(current, field, value));
  }

  const scanTitle = scan?.cardsightId
    ? `Scanned: ${[scan.cardName, scan.setName, scan.cardNumber && `#${scan.cardNumber}`].filter(Boolean).join(' · ')}`
    : undefined;
  const fillTone = fill.state === 'unmatched' || fill.state === 'unrecognised' ? 'warning' : fill.state === 'matched' ? 'success' : 'info';

  return (
    <div className="card-form">
      {scan && fill.state !== 'none' && !(entry.edited && fill.state === 'matching') ? (
        <Notice tone={fillTone} title={scanTitle}>{fill.note}</Notice>
      ) : null}
      {entry.error ? <Notice tone="error" title="Could not save this card">{entry.error}</Notice> : null}

      <section className="form-section">
        <div className="form-section-head">
          <h3>Card identification</h3>
          <p className="hint">Start with any of name, set or number; the others only suggest what fits. Only cards sold on TCGplayer can be saved.</p>
        </div>
        <div className="stack">
          <div className="row-2">
            <label className="field">Game
              <span className="select-wrap">
                <select value={card.game} onChange={(event) => onChange((current) => changeGame(current, event.target.value as Game))}>
                  <option value="Pokemon">Pokemon</option>
                  <option value="Magic">Magic: The Gathering</option>
                </select>
              </span>
            </label>
            {/* key={card.game}: a new game empties every card field. value: picking a number fills in name and set.
              minLength 0 lists options as soon as the field is focused, once another field has narrowed them */}
            <SearchField
              key={`card-name-${card.game}`}
              label="Card name"
              placeholder={card.setName ? 'Pick a card in this set' : 'e.g. Charizard ex'}
              minLength={card.setName ? 0 : 2}
              search={searchNames}
              optionKey={(name) => name}
              optionText={(name) => name}
              renderOption={(name) => name}
              onPick={(name) => onChange((current) => pickName(current, name))}
              onClear={() => onChange((current) => pickName(current, ''))}
              value={card.cardName}
            />
          </div>
          <div className="row-2">
            <SearchField
              key={`expansion-set-${card.game}`}
              label="Expansion set"
              placeholder={card.cardName ? 'Pick a set with this card' : 'e.g. Obsidian Flames'}
              minLength={card.cardName ? 0 : 2}
              search={searchSets}
              optionKey={(set) => set.setName}
              optionText={(set) => set.setName}
              renderOption={(set) => (
                <span>
                  {set.setName}
                  <small>{[set.setCode, `${set.versions} version${set.versions === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</small>
                </span>
              )}
              onPick={(set) => onChange((current) => pickSet(current, set.setName))}
              onClear={() => onChange((current) => pickSet(current, ''))}
              value={card.setName}
            />
            <SearchField
              key={`card-number-${card.game}`}
              label="Card number"
              placeholder="e.g. 125/197"
              minLength={card.cardName || card.setName ? 0 : 1}
              search={searchVersions}
              optionKey={(version) => version.tcgplayerId}
              optionText={versionLabel}
              renderOption={(version) => (
                <>
                  {version.imageUrl ? <img src={version.imageUrl} alt="" loading="lazy" /> : null}
                  <span>
                    {versionLabel(version)}
                    {/* Name and set too, unless both are already picked */}
                    <small>
                      {[card.cardName && card.setName ? null : `${version.cardName} · ${version.setName}`, version.rarity ?? 'Unknown rarity']
                        .filter(Boolean).join(' · ')}
                    </small>
                  </span>
                </>
              )}
              onPick={(version) => onChange((current) => pickVersion(current, version))}
              onClear={() => onChange((current) => pickVersion(current, null))}
              value={picked ? versionLabel(picked) : ''}
            />
          </div>
          <label className="field">Printing
            <span className="select-wrap">
              <select value={picked ? card.printing : ''} disabled={picked === null} onChange={(event) => update('printing', event.target.value)}>
                {picked === null
                  ? <option value="">Pick the exact card first</option>
                  : printingsOf(picked).map((printing) => <option key={printing}>{printing}</option>)}
              </select>
            </span>
          </label>
        </div>
      </section>

      <section className="form-section">
        <div className="form-section-head">
          <h3>Physical &amp; grading attributes</h3>
        </div>
        <div className="stack">
          <div className="row-2">
            <label className="field">Condition
              <span className="select-wrap">
                <select value={card.condition} onChange={(event) => update('condition', event.target.value as Condition)}>
                  {CONDITIONS.map((condition) => <option key={condition}>{condition}</option>)}
                </select>
              </span>
            </label>
            <label className="field">Card language
              <span className="select-wrap">
                <select value={card.language} onChange={(event) => update('language', event.target.value)}>
                  {LANGUAGES[card.game].map((language) => <option key={language}>{language}</option>)}
                </select>
              </span>
            </label>
          </div>
          <label className="field">Grading authority
            <span className="select-wrap">
              <select value={card.gradingAuthority} onChange={(event) => update('gradingAuthority', event.target.value as GradingAuthority)}>
                {GRADING_AUTHORITIES.map((authority) => (
                  <option key={authority} value={authority}>{authority === 'None' ? 'Not graded' : authority}</option>
                ))}
              </select>
            </span>
          </label>
          {/* Only graded cards have a grade and certificate number */}
          {graded ? (
            <div className="row-2">
              <label className="field">Certified grade
                <input
                  required
                  placeholder="e.g. 10"
                  value={card.grade}
                  onChange={(event) => update('grade', event.target.value)}
                />
              </label>
              <label className="field">Certificate serial number
                <input
                  placeholder="e.g. 9284710492"
                  value={card.certNumber}
                  onChange={(event) => update('certNumber', event.target.value)}
                />
              </label>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
