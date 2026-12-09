// The Make an offer form for a storefront card, in a dialog. Sends POST /api/offers.
// Open it by passing a card, close it by passing null. Esc and Cancel call onClose
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { makeOffer } from '../api/offersApi';
import type { Negotiation } from '../types/offers';
import type { StorefrontCard } from '../types/storefronts';
import { largeImage } from '../util/cardImage';
import { errorMessage } from '../util/errorHelpers';
import { money } from '../util/formatHelpers';
import { compareToAsking, readDollars } from '../util/offerAmounts';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';
export const MAX_NOTE_LENGTH = 500; // The backend's limit

interface Props {
  seller: string;     // Username, which identifies the seller to the backend
  sellerName?: string; // What to call them on screen (their display name). Defaults to the username
  card: StorefrontCard | null;
  onClose: () => void;
  onSent: (negotiation: Negotiation) => void;
}

export function OfferDialog({ seller, sellerName, card, onClose, onSent }: Props) {
  const sellerLabel = sellerName ?? seller;
  const ref = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A modal while there's a card. Each card starts with an empty form
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (card) {
      setAmount('');
      setNote('');
      setError(null);
      if (!dialog.open) dialog.showModal();
    }
    else if (dialog.open) dialog.close();
  }, [card]);

  const dollars = readDollars(amount);
  const comparison = dollars !== null && card ? compareToAsking(dollars, card.price) : null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!card || dollars === null || sending) return;
    setSending(true);
    setError(null);
    try {
      onSent(await makeOffer({
        sellerUsername: seller,
        tcgplayerId: card.tcgplayerId,
        printing: card.printing,
        amount: dollars,
        ...(note.trim() ? { note: note.trim() } : {}),
      }));
    }
    catch (err) {
      // e.g. 'You already have an open offer on this card.' The form stays open so the user can read it
      setError(errorMessage(err));
    }
    finally {
      setSending(false);
    }
  }

  return (
    <dialog ref={ref} className="offer-dialog" aria-labelledby="offer-title" onClose={onClose}>
      {card ? (
        <form className="offer-form" onSubmit={submit}>
          <div className="offer-card">
            <img src={card.cardImage ? largeImage(card.cardImage) : PLACEHOLDER_IMAGE} alt="" />
            <div>
              <h2 id="offer-title">Make an offer</h2>
              <p className="offer-card-name">{card.cardName}</p>
              <p className="offer-card-sub">{card.printing} · {card.condition ?? 'Condition not given'} · sold by {sellerLabel}</p>
              <p className="offer-asking">
                {card.price !== null ? <>Asking <strong>{money(card.price)}</strong></> : 'No asking price. Offer what you think is fair.'}
              </p>
            </div>
          </div>

          <label className="offer-field" htmlFor="offer-amount">
            Your offer
            <span className="money-input">
              <span aria-hidden="true">$</span>
              <input
                id="offer-amount"
                type="number"
                inputMode="decimal"
                min="0.01"
                max="99999.99"
                step="0.01"
                placeholder={card.price !== null ? card.price.toFixed(2) : '0.00'}
                required
                autoFocus
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
              />
            </span>
          </label>
          {comparison ? <p className="offer-compare">{comparison}</p> : null}

          <label className="offer-field" htmlFor="offer-note">
            <span>Note for {sellerLabel} <span className="offer-optional">(optional)</span></span>
            <textarea
              id="offer-note"
              maxLength={MAX_NOTE_LENGTH}
              placeholder="e.g. Can pick up Saturday"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          {error ? <p className="offer-error" role="alert">{error}</p> : null}

          <div className="offer-actions">
            <button className="btn" type="button" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" type="submit" disabled={dollars === null || sending}>
              {sending ? 'Sending…' : dollars !== null ? `Send offer of ${money(dollars)}` : 'Send offer'}
            </button>
          </div>
        </form>
      ) : null}
    </dialog>
  );
}
