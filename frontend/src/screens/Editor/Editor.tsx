// Editor screen: the form for a card's details. The card is picked from TCGplayer's catalog by name, set and number,
// filled in any order: each field only suggests what fits the others. Then it's saved as a draft (and into the user's
// inventory) or sent to Pricing
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { Notice } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { apiRequest } from '../../api/apiHelper';
import type { CardSet, CardVersion } from '../../types/cards';
import type { Condition, DraftInput, Game, GradingAuthority } from '../../types/drafts';
import type { ScannedCard } from '../../types/scanner';
import type { PricingCard } from '../../types/publisher';
import { errorMessage } from '../../util/errorHelpers';
import { largeImage } from '../../util/cardImage';
import { SearchField } from './components/SearchField';
import { clearPublishCard, setPublishCard } from '../../util/publishState';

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
  if (typeof state !== 'object' || state === null || !('scan' in state) ) return null;
  const scan = state.scan as ScannedCard | null;
  return scan && typeof scan.cardsightId === 'string' && typeof scan.cardName === 'string' ? scan : null;
}

function readPrev(state: unknown): PricingCard | null {
  if (typeof state !== 'object' || state === null || !('pricingCard' in state))
  return null;
  const card = state.pricingCard as PricingCard | null;
  return card;
}

// Lowercase letters and digits only. Sets also drop a code prefix and the word 'Set' ('SWSH07: Evolving Skies', 'Base Set')
const simplify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

// Card names are compared WITH case: 'Charizard ex' (Scarlet & Violet) and 'Charizard EX' (XY) are different cards.
// Spacing and punctuation are still ignored ('Mr. Mime' = 'Mr Mime')
const sameCardName = (a: string, b: string) => a.replace(/[^A-Za-z0-9]/g, '') === b.replace(/[^A-Za-z0-9]/g, '');
const simplifySet = (set: string) => simplify(set.slice(set.indexOf(':') + 1).replace(/\bset\b/gi, ''));
const simplifyNumber = (number: string) => simplify(number.split('/')[0] ?? '').replace(/^0+(?=\d)/, '');

// True if the card picked in the form is the one that was scanned, so CardSight's id belongs to it.
// CardSight and TCGplayer write sets and numbers differently ('Base' vs 'Base Set', '4' vs '4/102')
function matchesScan(card: DraftInput, scan: ScannedCard): boolean {
  if (scan.game !== null && scan.game !== card.game) return false;
  if (!sameCardName(card.cardName, scan.cardName)) return false;
  if (scan.setName && card.setName) {
    const picked = simplifySet(card.setName);
    const scanned = simplifySet(scan.setName);
    if (!picked.includes(scanned) && !scanned.includes(picked)) return false;
  }
  return !scan.cardNumber || !card.cardNumber || simplifyNumber(card.cardNumber) === simplifyNumber(scan.cardNumber);
}

// How well a TCGplayer set name fits CardSight's set name: 2 = same once simplified ('Base Set' / 'Base'),
// 1 = one contains the other ('Base Set (Shadowless)' / 'Base'), 0 = no match
function setScore(catalogSet: string, scannedSet: string): number {
  const catalog = simplifySet(catalogSet);
  const scanned = simplifySet(scannedSet);
  if (!catalog || !scanned) return 0;
  if (catalog === scanned) return 2;
  return catalog.includes(scanned) || scanned.includes(catalog) ? 1 : 0;
}

// What a scan could be matched to in the TCGplayer catalog. Null where it couldn't be decided
interface ScanMatch {
  cardName: string | null;
  setName: string | null;
  version: CardVersion | null; // Only when exactly one card fits, so the number can be filled in too
  candidates: number; // How many versions fit the name, number and set. Shown when the user has to pick
}

/*
 * Matches a scanned card to the TCGplayer catalog, using the same searches the Editor's fields use.
 *   1. Name: the catalog name that equals the scanned one, case included (the fields only accept catalog names)
 *   2. Number: that card's versions whose number equals the scanned one ('4' = '004/102')
 *   3. Set: the set whose name best fits CardSight's. Only filled in when one set fits best
 *
 * @param {ScannedCard} scan What the Scanner sent
 * @param {Game} game Which catalog to search
 * @returns {Promise<ScanMatch>} As much of the card as could be decided
 */
async function matchScan(scan: ScannedCard, game: Game): Promise<ScanMatch> {
  const none: ScanMatch = { cardName: null, setName: null, version: null, candidates: 0 };

  const names = await apiRequest<string[]>(`/api/cards/names?${new URLSearchParams({ game, q: scan.cardName })}`);
  // The exact name, case included. If the scan's case fits no name, accept a case-insensitive match only when there's
  // just one, so 'Charizard ex' never turns into 'Charizard EX'
  const exact = names.find((name) => sameCardName(name, scan.cardName));
  const ignoringCase = names.filter((name) => simplify(name) === simplify(scan.cardName));
  const cardName = exact ?? (ignoringCase.length === 1 ? ignoringCase[0]! : null);
  if (!cardName) return none;

  // The backend matches number prefixes ('4' also finds '40'), so keep only exact numbers here
  const params = new URLSearchParams({ game, name: cardName });
  const number = (scan.cardNumber.split('/')[0] ?? '').trim();
  if (number) params.set('q', number);
  const versions = (await apiRequest<CardVersion[]>(`/api/cards/versions?${params}`))
    .filter((version) => !number || (version.cardNumber !== null && simplifyNumber(version.cardNumber) === simplifyNumber(number)));
  if (versions.length === 0) return { ...none, cardName };

  // The best fitting set, if exactly one set fits best. With no scanned set, only when every version is in one set
  const sets = [...new Set(versions.map((version) => version.setName))];
  const scored = sets.map((set) => ({ set, score: scan.setName ? setScore(set, scan.setName) : 1 }));
  const best = Math.max(...scored.map((entry) => entry.score));
  const winners = scored.filter((entry) => entry.score === best);
  const setName = best > 0 && winners.length === 1 ? winners[0]!.set : sets.length === 1 ? sets[0]! : null;
  if (!setName) return { ...none, cardName, candidates: versions.length };

  const inSet = versions.filter((version) => version.setName === setName);
  return { cardName, setName, version: inSet.length === 1 ? inSet[0]! : null, candidates: inSet.length };
}

// What the inventory stores for the picked card. It has no columns for condition, language or certificate number, so
// 'grade' holds the grading company and grade, or the condition for a raw card (the same text the preview shows).
// Price and sites are empty until the card is priced and published
function inventoryCard(card: DraftInput, picked: CardVersion) {
  const graded = card.gradingAuthority !== 'None';
  return {
    cardId: picked.tcgplayerId,
    cardName: card.cardName,
    setName: card.setName,
    cardNumber: card.cardNumber,
    printing: card.printing,
    cardImage: picked.imageUrl ? largeImage(picked.imageUrl) : '',
    game: card.game,
    grade: graded ? `${card.gradingAuthority} ${card.grade}`.trim() : card.condition,
    price: null,
    cardStatus: 'Draft',
    sites: [] as string[],
  };
}

//-------
// Screen
//-------

export function Editor() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, confirm } = useUi();
  // Only re-read when the history entry changes
  const scan = useMemo(() => readScan(location.state), [location.state]);
  const prevCard = useMemo(() => readPrev(location.state), [location.state])
  // A scan picks the game. The user still picks the exact card below, since drafts need TCGplayer's id
  const [card, setCard] = useState<DraftInput>(() => ({ ...EMPTY_CARD, game: scan?.game ?? prevCard?.game ?? EMPTY_CARD.game, cardName: scan?.cardName ?? prevCard?.cardName ?? EMPTY_CARD.cardName, setName: scan?.setName ?? prevCard?.setName ?? EMPTY_CARD.setName, cardNumber: scan?.cardNumber ?? prevCard?.cardNumber ?? EMPTY_CARD.cardNumber, tcgplayerId: prevCard?.tcgplayerId ?? EMPTY_CARD.tcgplayerId, printing: prevCard?.printing ?? EMPTY_CARD.printing, cardsightId: scan?.cardsightId ?? prevCard?.cardsightId ?? EMPTY_CARD.cardsightId}));
  const [picked, setPicked] = useState<CardVersion | null>(null); // The exact card picked in the number field
  const [saving, setSaving] = useState(false);
  const [busyWith, setBusyWith] = useState<'save' | 'price' | null>(null);
  // Filling the fields from a scan: what happened, shown under the "Scanned:" line
  const [scanFill, setScanFill] = useState<string | null>(scan ? 'Filling in the scanned card…' : null);
  // Set once the user picks or clears anything, so a slow scan lookup never overwrites them
  const userEdited = useRef(false);

  // Update one field of the card, keeping the rest
  function update<K extends keyof DraftInput>(field: K, value: DraftInput[K]) {
    setCard((current) => ({ ...current, [field]: value }));
  }

  // The game decides which catalog the other fields search, so changing it starts every card field over
  function changeGame(game: Game) {
    userEdited.current = true;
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

  // Name, set and number can be picked in any order. Picking or clearing a name or set keeps the other one,
  // but the picked number belongs to one exact card, so it's cleared if that card no longer fits
  function pickName(cardName: string) {
    userEdited.current = true;
    if (picked && picked.cardName !== cardName) setPicked(null);
    setCard((current) => ({
      ...current,
      cardName,
      ...(picked && picked.cardName !== cardName ? NO_VERSION : {}),
    }));
  }

  function pickSet(setName: string) {
    userEdited.current = true;
    if (picked && picked.setName !== setName) setPicked(null);
    setCard((current) => ({
      ...current,
      setName,
      ...(picked && picked.setName !== setName ? NO_VERSION : {}),
    }));
  }

  // An exact card also decides the name and set, so picking the number first fills both in
  function pickVersion(version: CardVersion | null) {
    userEdited.current = true;
    setPicked(version);
    setCard((current) => (version === null ? { ...current, ...NO_VERSION } : {
      ...current,
      cardName: version.cardName,
      setName: version.setName,
      cardNumber: version.cardNumber ?? '',
      tcgplayerId: version.tcgplayerId,
      printing: printingsOf(version)[0] ?? 'Normal',
    }));
  }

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

  // Coming from the Scanner: fill in as much of the card as the scan decides, once, when the Editor opens
  useEffect(() => {
    if (!prevCard || scan) return;
    let cancelled = false;

    const params = new URLSearchParams({ game: prevCard.game, name: prevCard.cardName });
    if (prevCard.setName) params.set('set', prevCard.setName);

    apiRequest<CardVersion[]>(`/api/cards/versions?${params}`)
      .then((versions) => {
        if (cancelled || userEdited.current) return;

        const version = versions.find((v) => v.tcgplayerId === prevCard.tcgplayerId);
        if (!version) return;

        setPicked(version);
        setCard((current) => ({
          ...current,
          cardName: version.cardName,
          setName: version.setName,
          cardNumber: version.cardNumber ?? '',
          tcgplayerId: version.tcgplayerId,
          // Keep the printing they had chosen, if this card still offers it
          printing: printingsOf(version).includes(prevCard.printing) ? prevCard.printing : (printingsOf(version)[0] ?? 'Normal'),
        }));
      })
      .catch((err: unknown) => {
        if (!cancelled) toast(`Could not restore the card: ${errorMessage(err)}`);
      });

    return () => {
      cancelled = true;
    };
  }, [prevCard, scan, toast]);

  const isGraded = card.gradingAuthority !== 'None';

  // What gets saved and priced. CardSight's id is only kept while the picked card is the scanned one
  const cardToSend: DraftInput = { ...card, cardsightId: scan && matchesScan(card, scan) ? scan.cardsightId : null };

  // Save the card as a draft, then add it to the user's inventory. The backend creates the inventory if there isn't one yet.
  // Throws if the draft itself can't be saved. Returns the error message if only the inventory part failed, otherwise null
  async function saveDraft(version: CardVersion): Promise<string | null> {
    const headers = { 'Content-Type': 'application/json' };
    await apiRequest('/api/drafts/addDraft', 'POST', headers, cardToSend);

    // The draft is saved by now, so a failed inventory save is only reported. Staying here and saving again would make a second draft
    try {
      await apiRequest('/api/inventory/add', 'PUT', headers, inventoryCard(card, version));
      return null;
    }
    catch (err) {
      return errorMessage(err);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (picked === null) return; // The button is disabled until a card is picked, so this is only for TypeScript
    setSaving(true);
    setBusyWith('save');

    try {
      const inventoryError = await saveDraft(picked);
      toast(inventoryError === null
        ? 'Draft saved and added to your inventory.'
        : `Draft saved, but it couldn't be added to your inventory: ${inventoryError}`);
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
      setBusyWith(null);
    }
  }

  // Save the card as a draft too, remember it for the Publisher, then go to Pricing
  async function proceedToPricing() {
    if (picked === null) return;
    
    const alreadySaved = prevCard !== null && prevCard.tcgplayerId === picked.tcgplayerId;
    if (alreadySaved) {
      setPublishCard(picked.tcgplayerId);
      navigate('/pricing', { state: { card: cardToSend } });
      return;
    }
    
    setSaving(true);
    setBusyWith('price');

    try {
      const inventoryError = await saveDraft(picked);
      if (inventoryError === null) {
        setPublishCard(picked.tcgplayerId);
      }
      else {
        // Not in the inventory, so the Publisher can't find it. Pricing doesn't need it, so carry on
        clearPublishCard();
        toast(`Draft saved, but it couldn't be added to your inventory: ${inventoryError}`);
      }
      navigate('/pricing', { state: { card: cardToSend } });
    }
    catch (err) {
      // Stay on the form so the user can fix the problem and try again
      toast(`Could not save draft: ${errorMessage(err)}`);
    }
    finally {
      setSaving(false);
      setBusyWith(null);
    }
  }

  // Leaving with something half filled in asks first. An empty form just goes back
  async function discard() {
    if (picked !== null || card.cardName !== '' || card.setName !== '') {
      const sure = await confirm({
        title: 'Discard this card?',
        message: 'What you entered here has not been saved and will be lost.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      });
      if (!sure) return;
    }
    navigate('/drafts');
  }

  return (
    <>
      <PageHeader
        title="Card Attribute Editor"
        subtitle="Enter the card's details so we can find the exact card and price it accurately."
      />
      <div className="editor">
        <section className="panel">
          <h2>Card identification preview</h2>
          <div className="art-frame">
            {picked?.imageUrl
              ? <img className="is-card" src={largeImage(picked.imageUrl)} alt={picked.fullName} />
              : (
                <div className="art-empty">
                  <Icon name="image" size={30} />
                  <span>Pick a card and it shows up here</span>
                </div>
              )}
          </div>
          <div className="spec"><span>Card</span><strong>{card.cardName || '—'}</strong></div>
          <div className="spec"><span>Game System</span><strong>{card.game}</strong></div>
          <div className="spec"><span>Set / Number</span><strong>{[card.setName, picked ? versionLabel(picked) : ''].filter(Boolean).join(' · ') || '—'}</strong></div>
          <div className="spec"><span>Printing</span><strong>{picked ? card.printing : '—'}</strong></div>
          <div className="spec"><span>Condition</span><strong>{isGraded ? `${card.gradingAuthority} ${card.grade}`.trim() : card.condition}</strong></div>
        </section>
        <form className="panel" onSubmit={save}>
          <h2 className="lg">Card identification</h2>
          <p className="hint">Start with any of name, set or number; the others only suggest what fits. Only cards sold on TCGplayer can be saved.</p>
          {scan ? (
            <Notice tone={scanFill?.startsWith('Could not') || scanFill?.startsWith("Couldn't") ? 'warning' : 'info'} title={`Scanned: ${[scan.cardName, scan.setName, scan.cardNumber && `#${scan.cardNumber}`].filter(Boolean).join(' · ')}`}>
              {scanFill}
            </Notice>
          ) : null}
          <div className="stack">
            <div className="row-2">
              <label className="field">Game
                <span className="select-wrap">
                  <select value={card.game} onChange={(event) => changeGame(event.target.value as Game)}>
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
                onPick={pickName}
                onClear={() => pickName('')}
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
                onPick={(set) => pickSet(set.setName)}
                onClear={() => pickSet('')}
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
                onPick={pickVersion}
                onClear={() => pickVersion(null)}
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

          <h2 className="lg">Physical &amp; grading attributes</h2>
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
            {isGraded ? (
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
          <div className="form-actions">
            <button className="btn btn-ghost" type="button" onClick={discard}>Discard</button>
            {/* Strict: nothing can be saved or priced until an exact card is picked */}
            <div className="group">
              <button className={busyWith === 'save' ? 'btn is-busy' : 'btn'} type="submit" disabled={saving || picked === null}>
                {busyWith === 'save' ? 'Saving…' : 'Save draft'}
              </button>
              <button className={busyWith === 'price' ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="button" disabled={saving || picked === null} onClick={proceedToPricing}>
                {busyWith === 'price' ? 'Saving…' : <>Proceed to pricing<Icon name="chevron-right" size={16} /></>}
              </button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
