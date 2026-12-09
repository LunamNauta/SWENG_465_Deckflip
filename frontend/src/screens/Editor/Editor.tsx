// Editor screen: confirms the details of the cards before they are saved as drafts (and into the user's inventory).
//   - One card (typed in by hand, scanned alone, or back from Pricing): the card's picture and one form, with Save draft
//     and Proceed to pricing
//   - Several scanned cards: a list with one dropdown per card, each holding the same form, and one button that saves
//     every card that is ready
// Each card is picked from TCGplayer's catalog by name, set and number, filled in any order: each field only suggests
// what fits the others. A scanned card is looked up in the catalog on arrival, so most arrive filled in.
// The rules for a card live in util/scanEntries.ts; the fields are in components/CardForm.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { Collapsible } from '../../components/Collapsible';
import { useUi } from '../../components/UiContext';
import { Icon } from '../../components/Icon';
import { apiRequest } from '../../api/apiHelper';
import type { CardVersion } from '../../types/cards';
import type { DraftInput } from '../../types/drafts';
import { errorMessage } from '../../util/errorHelpers';
import { largeImage } from '../../util/cardImage';
import { clearPublishCard, setPublishCard } from '../../util/publishState';
import {
  applyMatch, cardToSend, entriesFromState, findScan, hasWork, isReady, matchFailed, readPricingCard, restorePicked, statusOf,
  subtitleOf, titleOf,
} from '../../util/scanEntries';
import type { EditorEntry } from '../../util/scanEntries';
import { CardForm } from './components/CardForm';
import { CardPreview } from './components/CardPreview';

// Cards looked up in the catalog at once when the Editor opens with a scan
const LOOKUP_CONCURRENCY = 3;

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

// Save the card as a draft, then add it to the user's inventory. The backend creates the inventory if there isn't one yet.
// Throws if the draft itself can't be saved. Returns the error message if only the inventory part failed, otherwise null
async function saveDraft(entry: EditorEntry, version: CardVersion): Promise<string | null> {
  const headers = { 'Content-Type': 'application/json' };
  await apiRequest('/api/drafts/addDraft', 'POST', headers, cardToSend(entry));

  // The draft is saved by now, so a failed inventory save is only reported. Staying here and saving again would make a second draft
  try {
    await apiRequest('/api/inventory/add', 'PUT', headers, inventoryCard(entry.card, version));
    return null;
  }
  catch (err) {
    return errorMessage(err);
  }
}

export function Editor() {
  const navigate = useNavigate();
  const location = useLocation();
  const { toast, confirm } = useUi();
  const prevCard = useMemo(() => readPricingCard(location.state), [location.state]);
  // The cards to confirm: every scanned card, the card back from Pricing, or one empty form. Only read when the Editor opens
  const [entries, setEntries] = useState<EditorEntry[]>(() => entriesFromState(location.state));
  const [busyWith, setBusyWith] = useState<'save' | 'price' | null>(null);
  const opening = useRef(entries);
  const saving = busyWith !== null;

  // Change one card, whichever card it is
  const change = useCallback((key: string, update: (entry: EditorEntry) => EditorEntry) => {
    setEntries((current) => current.map((entry) => (entry.key === key ? update(entry) : entry)));
  }, []);

  // Coming from the Scanner: find each scanned card in the catalog and fill in as much as the lookup decides, a few at a time.
  // A card the person has already changed is left alone (applyMatch)
  useEffect(() => {
    let cancelled = false;
    const waiting = opening.current.filter((entry) => entry.scan !== null && entry.fill.state === 'matching');
    let next = 0;

    async function worker() {
      while (!cancelled && next < waiting.length) {
        const entry = waiting[next++]!;
        try {
          const match = await findScan(entry.scan!, entry.card.game, (url) => apiRequest<unknown>(url));
          if (!cancelled) change(entry.key, (current) => applyMatch(current, match));
        }
        catch (err) {
          if (!cancelled) change(entry.key, (current) => matchFailed(current, errorMessage(err)));
        }
      }
    }
    for (let i = 0; i < Math.min(LOOKUP_CONCURRENCY, waiting.length); i++) void worker();

    return () => {
      cancelled = true;
    };
  }, [change]);

  // Coming back from Pricing: pick the exact card again, once
  useEffect(() => {
    const first = opening.current[0];
    if (!prevCard || !first || first.scan) return;
    let cancelled = false;

    const params = new URLSearchParams({ game: prevCard.game, name: prevCard.cardName });
    if (prevCard.setName) params.set('set', prevCard.setName);

    apiRequest<CardVersion[]>(`/api/cards/versions?${params}`)
      .then((versions) => {
        const version = versions.find((v) => v.tcgplayerId === prevCard.tcgplayerId);
        if (!cancelled && version) change(first.key, (current) => restorePicked(current, version, prevCard.printing));
      })
      .catch((err: unknown) => {
        if (!cancelled) toast(`Could not restore the card: ${errorMessage(err)}`);
      });

    return () => {
      cancelled = true;
    };
  }, [prevCard, change, toast]);

  const readyCount = entries.filter(isReady).length;
  const multiple = entries.length > 1;

  // Leaving with something half filled in asks first. An empty form just goes back
  async function discard() {
    if (entries.some(hasWork)) {
      const sure = await confirm({
        title: multiple ? 'Discard these cards?' : 'Discard this card?',
        message: multiple ? 'None of the scanned cards have been saved. They will be lost.' : 'What you entered here has not been saved and will be lost.',
        confirmLabel: 'Discard',
        cancelLabel: 'Keep editing',
        tone: 'danger',
      });
      if (!sure) return;
    }
    navigate('/drafts');
  }

  //--- one card ---

  async function save(event: FormEvent) {
    event.preventDefault();
    const entry = entries[0];
    if (!entry || entry.picked === null) return; // The button is disabled until a card is picked, so this is only for TypeScript
    setBusyWith('save');

    try {
      const inventoryError = await saveDraft(entry, entry.picked);
      toast(inventoryError === null
        ? 'Draft saved and added to your inventory.'
        : `Draft saved, but it couldn't be added to your inventory: ${inventoryError}`);
      navigate('/drafts');
    }
    catch (err) {
      // Stay on the form so the user can fix the problem and try again
      toast(`Could not save draft: ${errorMessage(err)}`);
    }
    finally {
      setBusyWith(null);
    }
  }

  // Save the card as a draft too, remember it for the Publisher, then go to Pricing
  async function proceedToPricing() {
    const entry = entries[0];
    if (!entry || entry.picked === null) return;
    const picked = entry.picked;

    const alreadySaved = prevCard !== null && prevCard.tcgplayerId === picked.tcgplayerId;
    if (alreadySaved) {
      setPublishCard(picked.tcgplayerId);
      navigate('/pricing', { state: { card: cardToSend(entry) } });
      return;
    }

    setBusyWith('price');

    try {
      const inventoryError = await saveDraft(entry, picked);
      if (inventoryError === null) {
        setPublishCard(picked.tcgplayerId);
      }
      else {
        // Not in the inventory, so the Publisher can't find it. Pricing doesn't need it, so carry on
        clearPublishCard();
        toast(`Draft saved, but it couldn't be added to your inventory: ${inventoryError}`);
      }
      navigate('/pricing', { state: { card: cardToSend(entry) } });
    }
    catch (err) {
      // Stay on the form so the user can fix the problem and try again
      toast(`Could not save draft: ${errorMessage(err)}`);
    }
    finally {
      setBusyWith(null);
    }
  }

  //--- several cards ---

  // Saves every card that is ready, one after another. A card that fails stays in the list with the reason; the rest are done
  async function saveReady() {
    const ready = entries.filter(isReady);
    if (ready.length === 0) {
      toast('No card is ready to save yet. Open each one and pick its exact card.');
      return;
    }
    setBusyWith('save');

    const done = new Set<string>();
    const failures = new Map<string, string>();
    let notInInventory = 0;
    for (const entry of ready) {
      try {
        if (await saveDraft(entry, entry.picked!) !== null) notInInventory++;
        done.add(entry.key);
      }
      catch (err) {
        failures.set(entry.key, errorMessage(err));
      }
    }
    setBusyWith(null);

    const left = entries.length - done.size;
    const saved = `${done.size} draft${done.size === 1 ? '' : 's'} saved`;
    if (left === 0) {
      toast(notInInventory === 0 ? `${saved} and added to your inventory.` : `${saved}, but ${notInInventory} couldn't be added to your inventory.`);
      navigate('/drafts');
      return;
    }
    setEntries((current) => current
      .filter((entry) => !done.has(entry.key))
      .map((entry) => (failures.has(entry.key) ? { ...entry, error: failures.get(entry.key)! } : entry)));
    const problems = failures.size > 0 ? `${failures.size} could not be saved` : `${left} still need${left === 1 ? 's' : ''} details`;
    toast(done.size > 0 ? `${saved}. ${problems}.` : `Nothing was saved. ${problems}.`);
  }

  async function remove(entry: EditorEntry, index: number) {
    if (hasWork(entry)) {
      const sure = await confirm({
        title: 'Remove this card?',
        message: `${titleOf(entry, index)} hasn't been saved and will be dropped from this list.`,
        confirmLabel: 'Remove',
        cancelLabel: 'Keep it',
        tone: 'danger',
      });
      if (!sure) return;
    }
    setEntries((current) => current.filter((other) => other.key !== entry.key));
  }

  //--- screen ---

  if (!multiple) {
    const entry = entries[0];
    if (!entry) return null;
    const onChange = (update: (current: EditorEntry) => EditorEntry) => change(entry.key, update);
    return (
      <>
        <PageHeader
          title="Card attribute editor"
          subtitle="Enter the card's details so we can find the exact card and price it accurately."
        />
        <div className="editor">
          <section className="panel">
            <h2>Card identification preview</h2>
            <CardPreview entry={entry} />
          </section>
          <form className="panel" onSubmit={save}>
            <CardForm entry={entry} onChange={onChange} />
            <div className="form-actions">
              <button className="btn btn-ghost" type="button" onClick={discard}>Discard</button>
              {/* Strict: nothing can be saved or priced until an exact card is picked */}
              <div className="group">
                <button className={busyWith === 'save' ? 'btn is-busy' : 'btn'} type="submit" disabled={saving || entry.picked === null}>
                  {busyWith === 'save' ? 'Saving…' : 'Save draft'}
                </button>
                <button className={busyWith === 'price' ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="button" disabled={saving || entry.picked === null} onClick={proceedToPricing}>
                  {busyWith === 'price' ? 'Saving…' : <>Proceed to pricing<Icon name="chevron-right" size={16} /></>}
                </button>
              </div>
            </div>
          </form>
        </div>
      </>
    );
  }

  const waiting = entries.length - readyCount;
  return (
    <>
      <PageHeader
        title="Confirm scanned cards"
        subtitle={`We found ${entries.length} cards. Open each one to check its details, then save everything that is ready.`}
      />
      <div className="entry-list-wrap">
        <div className="entry-summary" role="status">
          <strong>{entries.length} cards</strong>
          <span className="pill pill-green"><span className="pill-dot" />{readyCount} ready</span>
          {waiting > 0 ? <span className="pill pill-amber"><span className="pill-dot" />{waiting} need{waiting === 1 ? 's' : ''} details</span> : null}
        </div>

        <div className="entry-list">
          {entries.map((entry, index) => {
            const status = statusOf(entry);
            const onChange = (update: (current: EditorEntry) => EditorEntry) => change(entry.key, update);
            return (
              <Collapsible
                key={entry.key}
                className="entry"
                headingLevel={2}
                defaultOpen={index === 0}
                lead={entry.scan?.thumbnail
                  ? <img className="entry-thumb" src={entry.scan.thumbnail} alt="" />
                  : <span className="entry-thumb is-empty" aria-hidden="true">{index + 1}</span>}
                title={titleOf(entry, index)}
                subtitle={subtitleOf(entry)}
                meta={<span className={status.tone === 'neutral' ? 'pill' : `pill pill-${status.tone}`}><span className="pill-dot" />{status.label}</span>}
              >
                <div className="entry-body">
                  <CardPreview entry={entry} compact />
                  <div className="entry-fields">
                    <CardForm entry={entry} onChange={onChange} />
                    <div className="entry-foot">
                      <button className="btn btn-ghost" type="button" onClick={() => remove(entry, index)} disabled={saving}>
                        <Icon name="trash" size={16} />Remove this card
                      </button>
                    </div>
                  </div>
                </div>
              </Collapsible>
            );
          })}
        </div>

        <div className="form-actions entry-actions">
          <button className="btn btn-ghost" type="button" onClick={discard} disabled={saving}>Discard all</button>
          <div className="group">
            {waiting > 0 ? <span className="hint">{waiting} more need{waiting === 1 ? 's' : ''} details and stay here after saving.</span> : null}
            <button className={busyWith === 'save' ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="button" disabled={saving || readyCount === 0} onClick={saveReady}>
              {busyWith === 'save' ? 'Saving…' : `Save ${readyCount} draft${readyCount === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
