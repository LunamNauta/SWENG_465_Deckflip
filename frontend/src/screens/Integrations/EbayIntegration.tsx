// The eBay panel on the Integrations screen: connect an eBay account, choose the policies and ship-from address every
// listing uses, and see (and end) the cards that are live on eBay.
// Connecting leaves the app: the seller signs in on eBay's own page, and eBay sends the browser back to the backend,
// which sends it on to /integrations?ebay=connected (read in Integrations.tsx).
import { useEffect, useState } from 'react';
import { Collapsible } from '../../components/Collapsible';
import { useUi } from '../../components/UiContext';
import { EmptyState, Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import {
  disconnectEbay, endEbayListing, getEbayConnectUrl, getEbayListings, getEbayPolicies, getEbayStatus, optInToEbayPolicies,
  saveEbaySettings,
} from '../../api/ebayApi';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import type { EbayListing, EbayPolicies, EbayPolicy, EbaySettingsInput, EbayStatus } from '../../types/ebay';

// What the settings form shows. Strings, since that's what inputs hold
interface Form {
  shipping: string;   // Policy ids. '' means none chosen yet
  payment: string;
  returns: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

const EMPTY_FORM: Form = { shipping: '', payment: '', returns: '', city: '', state: '', postalCode: '', country: 'US' };

// The form as the saved settings have it
function formFrom(status: EbayStatus): Form {
  return {
    shipping: status.policies.fulfillmentPolicyId ?? '',
    payment: status.policies.paymentPolicyId ?? '',
    returns: status.policies.returnPolicyId ?? '',
    city: status.location?.city ?? '',
    state: status.location?.stateOrProvince ?? '',
    postalCode: status.location?.postalCode ?? '',
    country: status.location?.country ?? 'US',
  };
}

function listingPill(status: EbayListing['status']): { className: string; label: string } {
  if (status === 'published') return { className: 'pill pill-green', label: 'Live' };
  if (status === 'pending') return { className: 'pill pill-amber', label: 'Not finished' };
  return { className: 'pill', label: 'Ended' };
}

// One of the three policy pickers. The saved policy stays in the list even if eBay no longer has it, so it isn't lost silently
function PolicySelect({ id, label, value, list, onChange }: { id: string; label: string; value: string; list: EbayPolicy[]; onChange: (id: string) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <span className="select-wrap">
        <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Choose…</option>
          {value !== '' && !list.some((policy) => policy.id === value) ? <option value={value}>Saved policy (not found on eBay)</option> : null}
          {list.map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}
        </select>
      </span>
    </div>
  );
}

// startOpen: the seller just came back from eBay's sign-in page, so show the result instead of a closed panel
export function EbayIntegration({ startOpen = false }: { startOpen?: boolean }) {
  const { toast, confirm } = useUi();
  const [status, setStatus] = useState<EbayStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [policies, setPolicies] = useState<EbayPolicies | null>(null);
  const [policiesError, setPoliciesError] = useState<string | null>(null);
  const [loadingPolicies, setLoadingPolicies] = useState(false);
  // Bumped by the Refresh button, so the policies are asked for again
  const [policiesVersion, setPoliciesVersion] = useState(0);
  const [listings, setListings] = useState<EbayListing[]>([]);
  const [listingsError, setListingsError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [busy, setBusy] = useState<'connect' | 'disconnect' | 'save' | 'optin' | null>(null);
  const [endingId, setEndingId] = useState<number | null>(null);

  // Load where the user is in setting up eBay, and their eBay listings, when the screen opens
  useEffect(() => {
    let cancelled = false;

    getEbayStatus()
      .then((loaded) => {
        if (cancelled) return;
        setStatus(loaded);
        setForm(formFrom(loaded));
      })
      .catch((err: unknown) => {
        if (!cancelled) setStatusError(errorMessage(err));
      });

    getEbayListings()
      .then((loaded) => {
        if (!cancelled) setListings(loaded);
      })
      .catch((err: unknown) => {
        if (!cancelled) setListingsError(errorMessage(err));
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Once connected, ask eBay for the seller's policies, for the pickers
  const connected = status?.connected === true;
  useEffect(() => {
    if (!connected) {
      setPolicies(null);
      return;
    }

    let cancelled = false;
    setLoadingPolicies(true);
    setPoliciesError(null);

    getEbayPolicies()
      .then((loaded) => {
        if (!cancelled) setPolicies(loaded);
      })
      .catch((err: unknown) => {
        if (!cancelled) setPoliciesError(errorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoadingPolicies(false);
      });

    return () => {
      cancelled = true;
    };
  }, [connected, policiesVersion]);

  // Sends the browser to eBay. It comes back through the backend to this screen, so there's nothing to do after it succeeds
  async function connect() {
    setBusy('connect');
    try {
      window.location.assign(await getEbayConnectUrl());
    }
    catch (err) {
      toast(`Could not start connecting to eBay: ${errorMessage(err)}`);
      setBusy(null);
    }
  }

  async function disconnect() {
    const live = status?.activeListings ?? 0;
    const warning = live > 0
      ? `You have ${live} listing${live === 1 ? '' : 's'} live on eBay. ${live === 1 ? 'It stays' : 'They stay'} live, but you can't end ${live === 1 ? 'it' : 'them'} from Deckflip until you connect again. Disconnect anyway?`
      : 'Disconnect your eBay account?';
    const sure = await confirm({
      title: 'Disconnect eBay?',
      message: warning,
      confirmLabel: 'Disconnect',
      tone: 'danger',
    });
    if (!sure) return;

    setBusy('disconnect');
    try {
      const next = await disconnectEbay();
      setStatus(next);
      setForm(formFrom(next));
      toast('eBay disconnected.');
    }
    catch (err) {
      toast(`Could not disconnect: ${errorMessage(err)}`);
    }
    finally {
      setBusy(null);
    }
  }

  async function optIn() {
    setBusy('optin');
    try {
      setPolicies(await optInToEbayPolicies());
      toast('Business policies are on.');
    }
    catch (err) {
      toast(`Could not turn on business policies: ${errorMessage(err)}`);
    }
    finally {
      setBusy(null);
    }
  }

  // Saves only what changed, so an untouched address isn't sent to eBay again
  async function save() {
    if (!status) return;
    const input: EbaySettingsInput = {};
    if (form.shipping !== '' && form.shipping !== status.policies.fulfillmentPolicyId) input.fulfillmentPolicyId = form.shipping;
    if (form.payment !== '' && form.payment !== status.policies.paymentPolicyId) input.paymentPolicyId = form.payment;
    if (form.returns !== '' && form.returns !== status.policies.returnPolicyId) input.returnPolicyId = form.returns;

    // The address is all three of city, state and postal code, or none. eBay refuses a listing whose location lacks the city and state
    const city = form.city.trim();
    const state = form.state.trim();
    const postalCode = form.postalCode.trim();
    const country = form.country.trim().toUpperCase() || 'US';
    const typedAny = city !== '' || state !== '' || postalCode !== '';
    if (typedAny && (city === '' || state === '' || postalCode === '')) {
      toast('Enter the city, state and postal code you ship from.');
      return;
    }
    const saved = status.location;
    const changed = saved === null || city !== saved.city || state !== saved.stateOrProvince || postalCode !== saved.postalCode || country !== saved.country;
    if (typedAny && changed) {
      input.location = { postalCode, city, stateOrProvince: state, country };
    }

    if (Object.keys(input).length === 0) {
      toast('Nothing to save.');
      return;
    }

    setBusy('save');
    try {
      const next = await saveEbaySettings(input);
      setStatus(next);
      setForm(formFrom(next));
      toast('eBay settings saved.');
    }
    catch (err) {
      toast(`Could not save: ${errorMessage(err)}`);
    }
    finally {
      setBusy(null);
    }
  }

  async function endListing(listing: EbayListing) {
    const sure = await confirm({
      title: 'End this listing?',
      message: `"${listing.title}" will be taken off eBay.`,
      confirmLabel: 'End listing',
      tone: 'danger',
    });
    if (!sure) return;

    setEndingId(listing.id);
    try {
      const ended = await endEbayListing(listing.id);
      setListings((items) => items.map((item) => (item.id === ended.id ? ended : item)));
      setStatus((current) => (current ? { ...current, activeListings: Math.max(0, current.activeListings - 1) } : current));
      toast('Listing ended on eBay.');
    }
    catch (err) {
      toast(`Could not end the listing: ${errorMessage(err)}`);
    }
    finally {
      setEndingId(null);
    }
  }

  const liveCount = listings.filter((listing) => listing.status === 'published').length;
  const noPolicies = policies?.optedIn === true && (policies.fulfillment.length === 0 || policies.payment.length === 0 || policies.returns.length === 0);

  return (
    <Collapsible
      className="card ebay-panel"
      defaultOpen={startOpen}
      title="eBay"
      subtitle="List your cards on eBay straight from Publisher."
      lead={<span className="mark ebay"><img src="/assets/ebay.png" alt="" /></span>}
      meta={
        <>
          {status === null ? <span className="pill">{statusError ? 'Unavailable' : 'Checking…'}</span> : null}
          {status && !status.configured ? (
            <span className="pill pill-rose"><span className="pill-dot" />Not set up on this server</span>
          ) : null}
          {status?.configured && connected ? (
            <span className="pill pill-green">
              <span className="pill-dot" />
              {status.username ? `Connected as ${status.username}` : 'Connected'}
            </span>
          ) : null}
          {status?.configured && connected && !status.ready ? <span className="pill pill-amber">Finish setup</span> : null}
          {status?.configured && !connected ? <span className="pill">Not connected</span> : null}
          {status?.configured ? (
            <span className={status.environment === 'sandbox' ? 'pill pill-amber' : 'pill pill-cyan'}>
              {status.environment === 'sandbox' ? 'Sandbox (eBay test site)' : 'Live eBay'}
            </span>
          ) : null}
        </>
      }
    >
      {status === null && !statusError ? (
        <div className="skeleton-lines" role="status" aria-label="Checking your eBay account">
          <Skeleton width="45%" height={16} /><Skeleton width="80%" height={12} />
        </div>
      ) : null}

      {statusError ? <Notice tone="error" title="Could not load your eBay status">{statusError}</Notice> : null}

      {status && !status.configured ? (
        <Notice tone="info" title="eBay isn't set up on this server yet">
          Whoever runs Deckflip needs to add the eBay keys to backend/.env (see the eBay section of the README), then restart the backend.
        </Notice>
      ) : null}

      {status?.configured && !connected ? (
        <div className="ebay-actions">
          <button className={busy === 'connect' ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="button" disabled={busy !== null} onClick={connect}>
            {busy === 'connect' ? 'Opening eBay…' : <>Connect eBay account<Icon name="external" size={14} /></>}
          </button>
          <span className="market-reason ebay-secure"><Icon name="lock" size={14} />You'll sign in on eBay's own page. Deckflip never sees your eBay password.</span>
        </div>
      ) : null}

      {status && connected ? (
        <>
          <Collapsible
            className="is-nested"
            headingLevel={3}
            title="Listing settings"
            subtitle="The policies and ship-from address every listing uses."
            defaultOpen={!status.ready}
            meta={status.ready ? <span className="pill pill-green"><span className="pill-dot" />Ready to publish</span> : <span className="pill pill-amber">Needs setup</span>}
          >
            <p className="market-reason">
              Every card you list uses these. Shipping, payment and return policies hold the details Deckflip doesn't ask
              about, such as the carrier and your return window. You make them in eBay Seller Hub.
            </p>

            {loadingPolicies ? (
              <div className="ebay-grid" role="status" aria-label="Loading your eBay policies">
                <Skeleton height={44} /><Skeleton height={44} /><Skeleton height={44} />
              </div>
            ) : null}
            {policiesError ? <Notice tone="error" title="Could not load your policies">{policiesError}</Notice> : null}

            {policies && !policies.optedIn ? (
              <Notice
                tone="warning"
                title="Business policies are off"
                action={
                  <button className={busy === 'optin' ? 'btn btn-sm is-busy' : 'btn btn-sm'} type="button" disabled={busy !== null} onClick={optIn}>
                    {busy === 'optin' ? 'Turning on…' : 'Turn on'}
                  </button>
                }
              >
                Your eBay account doesn't use business policies yet. Turn them on, then create a shipping, payment and
                return policy in eBay Seller Hub.
              </Notice>
            ) : null}

            {policies?.optedIn ? (
              <div className="ebay-grid">
                <PolicySelect id="ebay-shipping" label="Shipping policy" value={form.shipping} list={policies.fulfillment} onChange={(id) => setForm({ ...form, shipping: id })} />
                <PolicySelect id="ebay-payment" label="Payment policy" value={form.payment} list={policies.payment} onChange={(id) => setForm({ ...form, payment: id })} />
                <PolicySelect id="ebay-returns" label="Return policy" value={form.returns} list={policies.returns} onChange={(id) => setForm({ ...form, returns: id })} />
              </div>
            ) : null}

            {noPolicies ? (
              <Notice tone="warning">
                Some of your policies are missing on eBay. Create them in Seller Hub (Account, then Business policies), then press Refresh.
              </Notice>
            ) : null}

            <div className="ebay-address">
              <div className="row-2">
                <div className="field">
                  <label htmlFor="ebay-city">Ship from city</label>
                  <input id="ebay-city" autoComplete="address-level2" maxLength={64} value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
                </div>
                <div className="field">
                  <label htmlFor="ebay-state">State (e.g. PA)</label>
                  <input id="ebay-state" autoComplete="address-level1" maxLength={64} value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} />
                </div>
              </div>
              <div className="row-2">
                <div className="field">
                  <label htmlFor="ebay-postal">Postal code</label>
                  <input
                    id="ebay-postal"
                    inputMode="text"
                    autoComplete="postal-code"
                    maxLength={12}
                    value={form.postalCode}
                    onChange={(event) => setForm({ ...form, postalCode: event.target.value })}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ebay-country">Country (2 letters)</label>
                  <input id="ebay-country" autoComplete="country" maxLength={2} value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} />
                </div>
              </div>
            </div>

            <div className="ebay-actions">
              <button className={busy === 'save' ? 'btn btn-primary is-busy' : 'btn btn-primary'} type="button" disabled={busy !== null} onClick={save}>
                {busy === 'save' ? 'Saving…' : 'Save settings'}
              </button>
              <button className="btn" type="button" disabled={loadingPolicies} onClick={() => setPoliciesVersion((version) => version + 1)}>
                <Icon name="refresh" size={14} />Refresh policies
              </button>
            </div>
            {!status.ready && status.missing.length > 0 ? (
              <Notice tone="warning" title="Finish setup to publish">{status.missing.join(' ')}</Notice>
            ) : null}
          </Collapsible>

          <Collapsible
            className="is-nested"
            headingLevel={3}
            title="Your eBay listings"
            subtitle="Ended listings are removed from this list 24 hours after they end."
            meta={liveCount > 0 ? <span className="pill pill-green"><span className="pill-dot" />{liveCount} live</span> : <span className="pill">{listings.length === 0 ? 'None yet' : 'None live'}</span>}
          >
            {listingsError ? <Notice tone="error" title="Could not load your listings">{listingsError}</Notice> : null}
            {!listingsError && listings.length === 0 ? (
              <EmptyState icon="tag" title="Nothing listed yet">
                Pick eBay in Publisher to list a card.
              </EmptyState>
            ) : null}
            {listings.length > 0 ? (
              <div className="ebay-listings" role="region" aria-label="Your eBay listings" tabIndex={0}>
                {listings.map((listing) => {
                  const pill = listingPill(listing.status);
                  return (
                    <div className="ebay-listing-row" key={listing.id}>
                      <div className="ebay-listing-info">
                        <strong>{listing.title}</strong>
                        <span className="cell-sub">
                          {money(listing.price)} · {listing.environment === 'sandbox' ? 'Sandbox · ' : ''}
                          {new Date(listing.publishedAt ?? listing.createdAt).toLocaleDateString()}
                          {listing.status === 'ended' && listing.endedAt ? ` · Ended ${new Date(listing.endedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}
                        </span>
                        {listing.lastError && listing.status !== 'published' ? <span className="market-warning">{listing.lastError}</span> : null}
                      </div>
                      <div className="ebay-listing-actions">
                        <span className={pill.className}><span className="pill-dot" />{pill.label}</span>
                        {listing.url ? <a className="btn btn-sm" href={listing.url} target="_blank" rel="noopener noreferrer" aria-label={`View ${listing.title} on eBay (opens in a new tab)`}>View on eBay<Icon name="external" size={13} /></a> : null}
                        {listing.status === 'published' ? (
                          <button className={endingId === listing.id ? 'btn btn-danger btn-sm is-busy' : 'btn btn-danger btn-sm'} type="button" disabled={endingId === listing.id} aria-label={`End listing: ${listing.title}`} onClick={() => endListing(listing)}>
                            {endingId === listing.id ? 'Ending…' : 'End listing'}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </Collapsible>

          <div className="ebay-actions">
            <button className={busy === 'disconnect' ? 'btn btn-danger is-busy' : 'btn btn-danger'} type="button" disabled={busy !== null} onClick={disconnect}>
              {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect eBay'}
            </button>
          </div>
        </>
      ) : null}
    </Collapsible>
  );
}
