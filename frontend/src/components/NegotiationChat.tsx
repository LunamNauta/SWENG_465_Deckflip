// The chat on one negotiation: a short back-and-forth between the buyer and the seller to agree on how to pay and where to ship.
// It's closed until opened (a screen full of negotiations shouldn't load a chat for each), then loads the messages and checks
// for new ones every few seconds while it stays open and the tab is showing. Loading the chat marks the other person's
// messages as read, so the parent is told to clear its unread count and the sidebar's.
import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { listMessages, sendMessage } from '../api/messagesApi';
import { notifyOffersChanged } from '../api/offersApi';
import type { Negotiation } from '../types/offers';
import type { ChatMessage, MessageKind } from '../types/payments';
import { errorMessage } from '../util/errorHelpers';
import { Icon } from './Icon';
import { otherName, shownName } from '../util/names';

export const MAX_MESSAGE_LENGTH = 1500; // The backend's limit (messages.service.ts)
const POLL_MS = 8000;

interface AddressForm {
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string;
}

const EMPTY_ADDRESS: AddressForm = { name: '', line1: '', line2: '', city: '', state: '', zip: '', country: 'United States' };

// The address as the lines of a label, which is how the other person copies it onto a package
export function addressText(form: AddressForm): string {
  const lines = [form.name, form.line1, form.line2, `${form.city}, ${form.state} ${form.zip}`.trim(), form.country];
  return lines.map((line) => line.trim()).filter(Boolean).join('\n');
}

// e.g. 'Nov 22, 8:15 PM'
function when(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

interface Props {
  negotiation: Negotiation;
  onRead: () => void; // The chat was opened, so what was unread isn't anymore
}

export function NegotiationChat({ negotiation, onRead }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [sharing, setSharing] = useState(false);
  const [address, setAddress] = useState<AddressForm>(EMPTY_ADDRESS);
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const other = otherName(negotiation);
  const offerId = negotiation.id;
  const unread = negotiation.unreadMessages;

  // While open: load the chat now, then again every few seconds, but not while the tab is in the background
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const load = () => {
      if (document.hidden) return;
      listMessages(offerId)
        .then((loaded) => {
          if (cancelled) return;
          setMessages(loaded);
          setError(null);
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(errorMessage(err));
        });
    };
    load();
    const timer = window.setInterval(load, POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [open, offerId]);

  // Opening the chat read it, and so did a new message arriving while it's open
  const total = messages?.length ?? 0;
  useEffect(() => {
    if (!open || messages === null) return;
    const log = logRef.current;
    if (log && total !== lastCount.current) log.scrollTop = log.scrollHeight;
    lastCount.current = total;
    if (unread > 0) {
      onRead();
      notifyOffersChanged();
    }
  }, [open, messages, total, unread, onRead]);

  async function send(kind: MessageKind, body: string): Promise<boolean> {
    setSending(true);
    setError(null);
    try {
      setMessages(await sendMessage(offerId, kind, body));
      return true;
    }
    catch (err) {
      setError(errorMessage(err));
      return false;
    }
    finally {
      setSending(false);
    }
  }

  async function submitText(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || sending) return;
    if (await send('text', text.trim())) setText('');
  }

  async function submitAddress(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (await send('address', addressText(address))) {
      setSharing(false);
      setAddress(EMPTY_ADDRESS);
    }
  }

  const setField = (field: keyof AddressForm) => (event: { target: { value: string } }) => setAddress((now) => ({ ...now, [field]: event.target.value }));
  const panelId = `${id}-panel`;
  const placeholder = negotiation.you === 'seller'
    ? 'e.g. Thanks! Where should I ship it?'
    : 'e.g. Thanks! Here is where to send it.';

  return (
    <div className="chat">
      <button className="chat-toggle" type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((now) => !now)}>
        <Icon name="chat" size={16} />
        <span>Messages with {other}</span>
        {unread > 0 ? <span className="tab-count" aria-label={`${unread} unread`}>{unread}</span> : null}
        <Icon name="chevron-down" size={16} className="chat-chevron" />
      </button>

      {open ? (
        <div id={panelId} className="chat-panel">
          <div
            ref={logRef}
            className="chat-log"
            role="log"
            aria-live="polite"
            aria-label={`Messages with ${other}`}
            tabIndex={0}
          >
            {messages === null && !error ? <p className="chat-empty">Loading messages…</p> : null}
            {messages?.length === 0 ? (
              <p className="chat-empty">
                No messages yet. Use this to agree on how to pay{negotiation.you === 'buyer' ? ' and to tell the seller where to send the card' : ' and to ask where to send the card'}.
              </p>
            ) : null}
            {messages?.map((message) => (
              <div key={message.id} className={message.mine ? 'chat-msg is-mine' : 'chat-msg'}>
                <span className="chat-meta">
                  <strong>{message.mine ? 'You' : shownName(message.sender, message.senderDisplayName)}</strong>
                  {' '}<time dateTime={message.createdAt}>{when(message.createdAt)}</time>
                </span>
                {message.kind === 'address' ? (
                  <div className="chat-bubble chat-address">
                    <span className="chat-address-label"><Icon name="truck" size={14} /> Shipping address</span>
                    <address>{message.body}</address>
                  </div>
                ) : (
                  <p className="chat-bubble">{message.body}</p>
                )}
              </div>
            ))}
          </div>

          {sharing ? (
            <form className="chat-form address-form" onSubmit={submitAddress}>
              <div className="address-grid">
                <div className="field address-wide">
                  <label htmlFor={`${id}-name`}>Full name</label>
                  <input id={`${id}-name`} required maxLength={120} autoComplete="name" value={address.name} onChange={setField('name')} />
                </div>
                <div className="field address-wide">
                  <label htmlFor={`${id}-line1`}>Street address</label>
                  <input id={`${id}-line1`} required maxLength={160} autoComplete="address-line1" value={address.line1} onChange={setField('line1')} />
                </div>
                <div className="field address-wide">
                  <label htmlFor={`${id}-line2`}>Apartment, suite <span className="offer-optional">(optional)</span></label>
                  <input id={`${id}-line2`} maxLength={160} autoComplete="address-line2" value={address.line2} onChange={setField('line2')} />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-city`}>City</label>
                  <input id={`${id}-city`} required maxLength={80} autoComplete="address-level2" value={address.city} onChange={setField('city')} />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-state`}>State</label>
                  <input id={`${id}-state`} required maxLength={60} autoComplete="address-level1" value={address.state} onChange={setField('state')} />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-zip`}>ZIP or postal code</label>
                  <input id={`${id}-zip`} required maxLength={20} autoComplete="postal-code" value={address.zip} onChange={setField('zip')} />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-country`}>Country</label>
                  <input id={`${id}-country`} required maxLength={60} autoComplete="country-name" value={address.country} onChange={setField('country')} />
                </div>
              </div>
              <p className="chat-hint">Only {other} will see this.</p>
              <div className="offer-actions">
                <button className="btn" type="button" disabled={sending} onClick={() => setSharing(false)}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={sending}>{sending ? 'Sending…' : `Send address to ${other}`}</button>
              </div>
            </form>
          ) : (
            <form className="chat-form" onSubmit={submitText}>
              <div className="field">
                <label htmlFor={`${id}-text`}>Message to {other}</label>
                <textarea
                  id={`${id}-text`}
                  maxLength={MAX_MESSAGE_LENGTH}
                  placeholder={placeholder}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                />
              </div>
              <p className="chat-hint">Never share card numbers or passwords here. To pay by card, use the Pay button on Stripe's page.</p>
              <div className="offer-actions">
                <button className="btn" type="button" onClick={() => setSharing(true)}>
                  <Icon name="truck" size={14} /> Share shipping address
                </button>
                <button className="btn btn-primary" type="submit" disabled={sending || !text.trim()}>{sending ? 'Sending…' : 'Send'}</button>
              </div>
            </form>
          )}

          {error ? <p className="offer-error" role="alert">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
