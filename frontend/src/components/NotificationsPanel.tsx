// What the bell shows: the offers that need the user. The same three reasons the sidebar's Offers badge counts
// (countWaitingOnYou), so the two always agree. Loaded each time the bell is opened, so it's never out of date
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { listOffers } from '../api/offersApi';
import type { Negotiation } from '../types/offers';
import { errorMessage } from '../util/errorHelpers';
import { money } from '../util/formatHelpers';
import { EmptyState } from './Feedback';

interface ToDo {
  id: number;   // The negotiation's rootId, which never changes
  card: string;
  text: string;
}

// What the user has to do on one negotiation, or null if nothing. An answer comes first, then a payment, then messages
function whatToDo(negotiation: Negotiation): string | null {
  const other = negotiation.you === 'seller' ? negotiation.buyer : negotiation.seller;
  if (negotiation.yourTurn) return `Answer ${other}'s offer of ${money(negotiation.amount)}`;
  if (negotiation.canPay) return `Pay ${other} ${money(negotiation.amount)}`;
  if (negotiation.unreadMessages > 0) {
    return `${negotiation.unreadMessages} new message${negotiation.unreadMessages === 1 ? '' : 's'} from ${other}`;
  }
  return null;
}

export function NotificationsPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [todos, setTodos] = useState<ToDo[] | null>(null); // null while loading
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setTodos(null);
    setError(null);

    // received: offers on your cards. sent: offers you made. Newest activity first across both
    Promise.all([listOffers('received'), listOffers('sent')])
      .then(([received, sent]) => {
        if (cancelled) return;
        const found = [...received, ...sent]
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          .flatMap((negotiation) => {
            const text = whatToDo(negotiation);
            return text ? [{ id: negotiation.rootId, card: negotiation.card.cardName, text }] : [];
          });
        setTodos(found);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err));
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  function goToOffers() {
    onClose();
    navigate('/offers');
  }

  const hasSomething = error !== null || (todos !== null && todos.length > 0);

  return (
    <>
      <div className="dialog-body">
        <h2 id="notify-title">Notifications</h2>
        {error ? <p>Couldn't check your offers: {error}</p> : null}
        {!error && todos === null ? <p>Checking your offers…</p> : null}
        {todos && todos.length === 0 ? (
          <EmptyState icon="bell" title="You're all caught up">
            Offers to answer, payments to make, and new messages show up here.
          </EmptyState>
        ) : null}
        {todos && todos.length > 0 ? (
          <>
            <p>{todos.length} {todos.length === 1 ? 'offer needs' : 'offers need'} you.</p>
            <ul className="copy-rows notify-list">
              {todos.map((todo) => (
                <li className="copy-row" key={todo.id}>
                  <span>{todo.text}</span>
                  <strong>{todo.card}</strong>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      <div className="dialog-actions">
        <button className="btn" type="button" onClick={onClose}>Close</button>
        {hasSomething ? <button className="btn btn-primary" type="button" onClick={goToOffers}>Go to Offers</button> : null}
      </div>
    </>
  );
}
