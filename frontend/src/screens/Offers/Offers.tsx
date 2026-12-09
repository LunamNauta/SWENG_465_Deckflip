// Offers screen: offers on your cards (Received) and offers you made on other sellers' cards (Sent).
// Data flow: GET /api/offers?box=received and ?box=sent -> one card per negotiation, with its back-and-forth
//   -> Accept, Counter, Decline or Withdraw (POST /api/offers/:id/...) -> the negotiation as it is now replaces the old one
// Once an offer is accepted the buyer pays on Stripe's page (Pay button -> POST /api/payments/checkout -> Stripe -> back here as
// ?payment=success&offer=ID), and both sides can chat to agree on anything else (NegotiationChat)
// The tab is in the address (?box=sent), so the storefront can link straight to Sent
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { answerOffer, counterOffer, listOffers } from '../../api/offersApi';
import { getCheckoutUrl, syncPayment } from '../../api/paymentsApi';
import { readSessionUser } from '../../auth/session';
import { Notice } from '../../components/Feedback';
import { NegotiationChat } from '../../components/NegotiationChat';
import { MAX_NOTE_LENGTH } from '../../components/OfferDialog';
import { PageHeader } from '../../components/PageHeader';
import { ShareStorefront } from '../../components/ShareStorefront';
import { useUi } from '../../components/UiContext';
import type { Negotiation, OfferBox, OfferStep } from '../../types/offers';
import { largeImage } from '../../util/cardImage';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { compareToAsking, readDollars } from '../../util/offerAmounts';
import { storefrontPath } from '../../util/storefronts';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

const TABS: { box: OfferBox; label: string }[] = [
  { box: 'received', label: 'Received' },
  { box: 'sent', label: 'Sent' },
];

// How often the lists are loaded again while the page is open, so a payment or an answer from the other person shows up
const REFRESH_MS = 30_000;

// Needs you: an offer to answer, a payment to make, or a message to read. Then waiting on them, then finished ones.
// Newest activity first within each
function needsYou(negotiation: Negotiation): boolean {
  return negotiation.yourTurn || negotiation.unreadMessages > 0 || negotiation.canPay;
}

function ordered(list: Negotiation[]): Negotiation[] {
  const rank = (negotiation: Negotiation) => (needsYou(negotiation) ? 0 : negotiation.status === 'pending' ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || b.updatedAt.localeCompare(a.updatedAt));
}

// e.g. 'Nov 22, 8:15 PM'
function when(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function StatusPill({ negotiation }: { negotiation: Negotiation }) {
  const other = negotiation.you === 'seller' ? negotiation.buyer : negotiation.seller;
  if (negotiation.status === 'pending') {
    return negotiation.yourTurn
      ? <span className="pill pill-amber">Waiting on you</span>
      : <span className="pill pill-cyan">Waiting on {other}</span>;
  }
  if (negotiation.status === 'accepted') {
    return negotiation.payment?.status === 'paid'
      ? <span className="pill pill-green">Paid</span>
      : <span className="pill pill-green">Accepted</span>;
  }
  if (negotiation.status === 'declined') return <span className="pill pill-rose">Declined</span>;
  return <span className="pill">Withdrawn</span>;
}

// The back-and-forth, oldest first, ending with how it closed
function Steps({ negotiation }: { negotiation: Negotiation }) {
  const name = (side: OfferStep['madeBy']) => (side === negotiation.you ? 'You' : side === 'buyer' ? negotiation.buyer : negotiation.seller);
  const newest = negotiation.steps[negotiation.steps.length - 1];
  // Accepting and declining are done by whoever didn't make the newest offer. Withdrawing is done by whoever did
  const closer = newest ? (negotiation.status === 'withdrawn' ? newest.madeBy : newest.madeBy === 'buyer' ? 'seller' : 'buyer') : null;
  const closing = { accepted: 'accepted', declined: 'declined', withdrawn: 'withdrew the offer' } as const;

  return (
    <ol className="negotiation-steps">
      {negotiation.steps.map((step, index) => (
        <li key={step.id} className={index === negotiation.steps.length - 1 && negotiation.status === 'pending' ? 'is-newest' : undefined}>
          <span>
            <strong>{name(step.madeBy)}</strong> {index === 0 ? 'offered' : 'countered with'} <strong>{money(step.amount)}</strong>
            {' '}<time dateTime={step.createdAt}>{when(step.createdAt)}</time>
          </span>
          {step.note ? <q>{step.note}</q> : null}
        </li>
      ))}
      {closer && negotiation.status !== 'pending' && negotiation.status !== 'countered' ? (
        <li className={`is-closed is-${negotiation.status}`}>
          <span>
            <strong>{name(closer)}</strong> {closing[negotiation.status]}
            {' '}<time dateTime={negotiation.updatedAt}>{when(negotiation.updatedAt)}</time>
          </span>
        </li>
      ) : null}
    </ol>
  );
}

// What happens after an offer is accepted: the buyer pays on Stripe, or the two sort it out in the chat
function PaymentPanel({ negotiation, onError }: { negotiation: Negotiation; onError: (message: string) => void }) {
  const [opening, setOpening] = useState(false);
  const other = negotiation.you === 'seller' ? negotiation.buyer : negotiation.seller;
  const { payment } = negotiation;
  const tooSmall = Math.round(negotiation.amount * 100) < 50;

  // Sends the browser to Stripe's payment page. The buyer comes back here as ?payment=success
  async function pay() {
    setOpening(true);
    try {
      window.location.assign(await getCheckoutUrl(negotiation.id));
    }
    catch (err) {
      onError(errorMessage(err));
      setOpening(false);
    }
  }

  if (payment?.status === 'paid') {
    return (
      <Notice tone="success" title={`Paid ${money(negotiation.amount)}`}>
        {negotiation.you === 'buyer'
          ? `Your payment went to ${other}. Share your shipping address in Messages if you haven't yet.`
          : `${other} paid ${money(negotiation.amount)}. Ship the card to the address in Messages. Then remove it from your Inventory and end any eBay listing of it, so it can't be sold twice.`}
      </Notice>
    );
  }

  if (negotiation.you === 'buyer') {
    if (negotiation.canPay) {
      return (
        <div className="payment-box">
          <div className="negotiation-actions">
            <button className="btn btn-primary" type="button" disabled={opening} onClick={pay}>
              {opening ? 'Opening Stripe…' : payment?.status === 'pending' ? `Continue to pay ${money(negotiation.amount)}` : `Pay ${money(negotiation.amount)}`}
            </button>
            <span className="negotiation-note">You'll pay by card on Stripe's secure page. {other} is paid directly.</span>
          </div>
        </div>
      );
    }
    return (
      <p className="negotiation-note">
        {tooSmall
          ? 'Card payments start at $0.50. Use Messages to agree on another way to pay.'
          : `${other} hasn't set up card payments. Use Messages to ask how they'd like to be paid.`}
      </p>
    );
  }

  // The seller's side
  if (payment?.status === 'pending') return <p className="negotiation-note">{other} has opened the payment page and hasn't paid yet.</p>;
  if (negotiation.sellerAcceptsPayments && !tooSmall) return <p className="negotiation-note">Waiting for {other} to pay. You'll see it here when they do.</p>;
  return (
    <p className="negotiation-note">
      {tooSmall ? 'Card payments start at $0.50. ' : `${other} can't pay by card yet. `}
      <Link to="/integrations">Set up payments in Integrations</Link>, or use Messages to share how you'd like to be paid.
    </p>
  );
}

function NegotiationCard({ negotiation, onChange }: { negotiation: Negotiation; onChange: (updated: Negotiation) => void }) {
  const { toast } = useUi();
  const [busy, setBusy] = useState<'accept' | 'decline' | 'withdraw' | 'counter' | null>(null);
  const [countering, setCountering] = useState(false);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const other = negotiation.you === 'seller' ? negotiation.buyer : negotiation.seller;
  const dollars = readDollars(amount);
  const sameAmount = dollars !== null && dollars === negotiation.amount;
  const formId = `counter-${negotiation.rootId}`;
  // The chat was opened, so its messages are read. The server already knows. This clears the count on screen
  const markRead = useCallback(() => onChange({ ...negotiation, unreadMessages: 0 }), [negotiation, onChange]);

  async function answer(action: 'accept' | 'decline' | 'withdraw', done: string) {
    setBusy(action);
    setError(null);
    try {
      onChange(await answerOffer(negotiation.id, action));
      toast(done);
    }
    catch (err) {
      setError(errorMessage(err));
    }
    finally {
      setBusy(null);
    }
  }

  async function sendCounter(event: FormEvent) {
    event.preventDefault();
    if (dollars === null || sameAmount || busy !== null) return;
    setBusy('counter');
    setError(null);
    try {
      const updated = await counterOffer(negotiation.id, dollars, note);
      setCountering(false);
      setAmount('');
      setNote('');
      onChange(updated);
      toast(`Counter of ${money(dollars)} sent to ${other}.`);
    }
    catch (err) {
      setError(errorMessage(err));
    }
    finally {
      setBusy(null);
    }
  }

  let counterHint: string | null = null;
  if (sameAmount) counterHint = 'That is the amount already offered. Accept it instead, or pick a different amount.';
  else if (dollars !== null) counterHint = compareToAsking(dollars, negotiation.card.askingPrice);

  return (
    <li className={negotiation.yourTurn ? 'card negotiation is-turn' : 'card negotiation'}>
      <img
        className="negotiation-image"
        src={negotiation.card.cardImage ? largeImage(negotiation.card.cardImage) : PLACEHOLDER_IMAGE}
        alt=""
        loading="lazy"
        onError={(event) => {
          event.currentTarget.src = PLACEHOLDER_IMAGE;
        }}
      />
      <div className="negotiation-main">
        <div className="negotiation-head">
          <div className="negotiation-who">
            <h2 className="negotiation-title">{negotiation.card.cardName}</h2>
            <p className="cell-sub">
              {negotiation.card.printing} ·{' '}
              {negotiation.you === 'seller'
                ? <>Buyer <strong>{negotiation.buyer}</strong></>
                : <>Seller <Link to={storefrontPath(negotiation.seller)}>{negotiation.seller}</Link></>}
            </p>
          </div>
          <StatusPill negotiation={negotiation} />
        </div>

        <dl className="seller-stats">
          <div>
            <dt>Asking</dt>
            <dd>{negotiation.card.askingPrice !== null ? money(negotiation.card.askingPrice) : 'No price'}</dd>
          </div>
          <div>
            <dt>{negotiation.status === 'accepted' ? 'Agreed' : 'Latest offer'}</dt>
            <dd>{money(negotiation.amount)}</dd>
          </div>
        </dl>

        <Steps negotiation={negotiation} />

        {negotiation.yourTurn && !countering ? (
          <div className="negotiation-actions">
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy !== null}
              onClick={() => answer('accept', `You accepted ${money(negotiation.amount)} from ${other}.`)}
            >
              {busy === 'accept' ? 'Accepting…' : `Accept ${money(negotiation.amount)}`}
            </button>
            <button className="btn" type="button" disabled={busy !== null} onClick={() => setCountering(true)}>Counter</button>
            <button className="btn" type="button" disabled={busy !== null} onClick={() => answer('decline', 'Offer declined.')}>
              {busy === 'decline' ? 'Declining…' : 'Decline'}
            </button>
          </div>
        ) : null}

        {negotiation.canWithdraw ? (
          <div className="negotiation-actions">
            <span className="negotiation-note">Waiting on {other} to answer.</span>
            <button className="btn" type="button" disabled={busy !== null} onClick={() => answer('withdraw', 'Offer withdrawn.')}>
              {busy === 'withdraw' ? 'Withdrawing…' : 'Withdraw offer'}
            </button>
          </div>
        ) : null}

        {countering ? (
          <form className="counter-form" onSubmit={sendCounter}>
            <label className="offer-field" htmlFor={`${formId}-amount`}>
              Your counter
              <span className="money-input">
                <span aria-hidden="true">$</span>
                <input
                  id={`${formId}-amount`}
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="99999.99"
                  step="0.01"
                  placeholder={negotiation.amount.toFixed(2)}
                  required
                  autoFocus
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </span>
            </label>
            <label className="offer-field" htmlFor={`${formId}-note`}>
              <span>Note for {other} <span className="offer-optional">(optional)</span></span>
              <textarea
                id={`${formId}-note`}
                maxLength={MAX_NOTE_LENGTH}
                placeholder="e.g. Meet me in the middle?"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
            {counterHint ? <p className="offer-compare">{counterHint}</p> : null}
            <div className="offer-actions">
              <button className="btn" type="button" disabled={busy !== null} onClick={() => setCountering(false)}>Cancel</button>
              <button className="btn btn-primary" type="submit" disabled={dollars === null || sameAmount || busy !== null}>
                {busy === 'counter' ? 'Sending…' : dollars !== null && !sameAmount ? `Send counter of ${money(dollars)}` : 'Send counter'}
              </button>
            </div>
          </form>
        ) : null}

        {error ? <p className="offer-error" role="alert">{error}</p> : null}

        {negotiation.status === 'accepted' ? <PaymentPanel negotiation={negotiation} onError={setError} /> : null}

        <NegotiationChat negotiation={negotiation} onRead={markRead} />
      </div>
    </li>
  );
}

function EmptyBox({ box }: { box: OfferBox }) {
  const account = readSessionUser();
  if (box === 'received') {
    return (
      <section className="card public-panel">
        <p className="public-note">No offers on your cards yet. Buyers make offers from your storefront, so share it to get some.</p>
        {account ? (
          <div className="share-strip-actions">
            <Link className="btn" to={storefrontPath(account.username)}>View my storefront</Link>
            <ShareStorefront username={account.username} label="Share my storefront" />
          </div>
        ) : null}
      </section>
    );
  }
  return (
    <section className="card public-panel">
      <p className="public-note">You haven't made any offers yet. Find a card on a seller's storefront and press Make an offer.</p>
      <div className="share-strip-actions">
        <Link className="btn" to="/sellers">Browse sellers</Link>
      </div>
    </section>
  );
}

export function Offers() {
  const { toast } = useUi();
  const [params, setParams] = useSearchParams();
  const box: OfferBox = params.get('box') === 'sent' ? 'sent' : 'received';
  const [lists, setLists] = useState<Record<OfferBox, Negotiation[] | null>>({ received: null, sent: null });
  const [error, setError] = useState<string | null>(null);
  // Stripe sends the buyer back as /offers?box=sent&payment=success&offer=ID (or payment=cancelled). Kept in state so clearing
  // it from the address doesn't lose it
  const [returned] = useState(() => ({ payment: params.get('payment'), offerId: Number(params.get('offer')) }));
  const syncing = useRef<Promise<void> | null>(null);

  useEffect(() => {
    if (returned.payment !== null) setParams({ box }, { replace: true });
  // Only on the first render: it clears what Stripe added to the address
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Both boxes at once, so each tab can show how many need you
  const load = useCallback(async () => {
    const [received, sent] = await Promise.all([listOffers('received'), listOffers('sent')]);
    setLists({ received, sent });
    return { received, sent };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Back from Stripe: ask the backend to check the payment first, so it shows as paid without waiting for Stripe's webhook
      if (returned.payment === 'success' && Number.isInteger(returned.offerId) && returned.offerId > 0) {
        // One check only, even though React runs this effect twice while developing
        syncing.current ??= syncPayment(returned.offerId).catch(() => {
          // The webhook will still record it. The lists below show whatever is known
        });
        await syncing.current;
      }
      const loaded = await load();
      if (cancelled) return;
      if (returned.payment === 'success') {
        const paid = loaded.sent.some((negotiation) => negotiation.id === returned.offerId && negotiation.payment?.status === 'paid');
        toast(paid ? 'Payment received. Thank you! Share your shipping address in Messages.' : 'Payment sent. Stripe is still confirming it, so it will show as paid here shortly.');
      }
      else if (returned.payment === 'cancelled') {
        toast('Payment cancelled. You can pay any time from the offer.');
      }
    })().catch((err: unknown) => {
      if (!cancelled) setError(errorMessage(err));
    });
    return () => {
      cancelled = true;
    };
  }, [load, returned, toast]);

  // Keep it fresh while the page is open, so a payment or an answer from the other person appears without a reload
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) load().catch(() => {});
    }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [load]);

  const replace = useCallback((updated: Negotiation) => {
    const which: OfferBox = updated.you === 'seller' ? 'received' : 'sent';
    setLists((current) => ({
      ...current,
      [which]: (current[which] ?? []).map((negotiation) => (negotiation.rootId === updated.rootId ? updated : negotiation)),
    }));
  }, []);

  const current = lists[box];
  const shown = useMemo(() => (current ? ordered(current) : null), [current]);
  const waiting = (which: OfferBox) => (lists[which] ?? []).filter(needsYou).length;

  return (
    <>
      <PageHeader title="Offers" subtitle="Answer offers on your cards, pay for accepted ones, and message the other person about payment and shipping." />

      <div className="offer-tabs" role="group" aria-label="Which offers">
        {TABS.map((tab) => {
          const count = waiting(tab.box);
          return (
            <button
              key={tab.box}
              className={box === tab.box ? 'offer-tab is-on' : 'offer-tab'}
              type="button"
              aria-pressed={box === tab.box}
              onClick={() => setParams({ box: tab.box })}
            >
              {tab.label}
              {count > 0 ? <span className="tab-count" aria-label={`${count} need you`}>{count}</span> : null}
            </button>
          );
        })}
      </div>

      {error ? (
        <section className="card public-panel"><p className="public-note">Couldn't load your offers: {error}</p></section>
      ) : shown === null ? (
        <section className="card public-panel"><p className="public-note">Loading offers…</p></section>
      ) : shown.length === 0 ? (
        <EmptyBox box={box} />
      ) : (
        <ul className="negotiation-list">
          {shown.map((negotiation) => <NegotiationCard key={negotiation.rootId} negotiation={negotiation} onChange={replace} />)}
        </ul>
      )}
    </>
  );
}
