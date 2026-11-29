// The eBay panel on the Integrations screen: connect an eBay account, choose the policies and ship-from address every
// listing uses, and see (and end) the cards that are live on eBay.
// Connecting leaves the app: the seller signs in on eBay's own page, and eBay sends the browser back to the backend,
// which sends it on to /integrations?ebay=connected (read in Integrations.tsx).
import { useEffect, useState } from 'react';
import { useUi } from '../../components/UiContext';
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

function listingPill(status: EbayListing['status']): { className: string; label: string; dot: string } {
  if (status === 'published') return { className: 'pill pill-green', label: 'Live', dot: '/assets/dot-green.svg' };
  if (status === 'pending') return { className: 'pill pill-amber', label: 'Not finished', dot: '/assets/dot-amber.svg' };
  return { className: 'pill', label: 'Ended', dot: '/assets/dot-muted.svg' };
}

// One of the three policy pickers. The saved policy stays in the list even if eBay no longer has it, so it isn't lost silently
function PolicySelect({ label, value, list, onChange }: { label: string; value: string; list: EbayPolicy[]; onChange: (id: string) => void }) {
  return (
    <label className="field">{label}
      <span className="select-wrap">
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">Choose…</option>
          {value !== '' && !list.some((policy) => policy.id === value) ? <option value={value}>Saved policy (not found on eBay)</option> : null}
          {list.map((policy) => <option key={policy.id} value={policy.id}>{policy.name}</option>)}
        </select>
        <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
      </span>
    </label>
  );
}

export function EbayIntegration() {
  const { toast } = useUi();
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
    if (!window.confirm(warning)) return;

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
    if (!window.confirm(`Take "${listing.title}" off eBay?`)) return;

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

  const noPolicies = policies?.optedIn === true && (policies.fulfillment.length === 0 || policies.payment.length === 0 || policies.returns.length === 0);

  return (
    <article className="card ebay-panel">
      <div className="ebay-head">
        <div className="ebay-title">
          <div className="mark ebay"><img src="/assets/ebay.png" alt="" /></div>
          <div>
            <h2>eBay</h2>
            <p>List your cards on eBay straight from Publisher.</p>
          </div>
        </div>
        <div className="ebay-pills">
          {status === null ? <span className="pill">{statusError ? 'Unavailable' : 'Checking…'}</span> : null}
          {status && !status.configured ? (
            <span className="pill pill-rose"><img src="/assets/dot-rose.svg" alt="" width={6} height={6} />Not set up on this server</span>
          ) : null}
          {status?.configured && connected ? (
            <span className="pill pill-green">
              <img src="/assets/dot-green.svg" alt="" width={6} height={6} />
              {status.username ? `Connected as ${status.username}` : 'Connected'}
            </span>
          ) : null}
          {status?.configured && !connected ? <span className="pill">Not connected</span> : null}
          {status?.configured ? (
            <span className={status.environment === 'sandbox' ? 'pill pill-amber' : 'pill pill-cyan'}>
              {status.environment === 'sandbox' ? 'Sandbox (eBay test site)' : 'Live eBay'}
            </span>
          ) : null}
        </div>
      </div>

      {statusError ? <p className="market-warning">Could not load your eBay status: {statusError}</p> : null}

      {status && !status.configured ? (
        <p className="market-reason">
          eBay isn't set up on this server yet. Whoever runs Deckflip needs to add the eBay keys to backend/.env (see the
          eBay section of the README), then restart the backend.
        </p>
      ) : null}

      {status?.configured && !connected ? (
        <div className="ebay-actions">
          <button className="btn btn-primary" type="button" disabled={busy !== null} onClick={connect}>
            {busy === 'connect' ? 'Opening eBay…' : 'Connect eBay account'}
          </button>
          <span className="market-reason">You'll sign in on eBay's own page. Deckflip never sees your eBay password.</span>
        </div>
      ) : null}

      {status && connected ? (
        <>
          <section className="ebay-section">
            <h3>Listing settings</h3>
            <p className="market-reason">
              Every card you list uses these. Shipping, payment and return policies hold the details Deckflip doesn't ask
              about, such as the carrier and your return window. You make them in eBay Seller Hub.
            </p>

            {loadingPolicies ? <p className="market-reason">Loading your eBay policies…</p> : null}
            {policiesError ? <p className="market-warning">Could not load your policies: {policiesError}</p> : null}

            {policies && !policies.optedIn ? (
              <div className="ebay-actions">
                <p className="market-warning">
                  Your eBay account doesn't use business policies yet. Turn them on, then create a shipping, payment and
                  return policy in eBay Seller Hub.
                </p>
                <button className="btn" type="button" disabled={busy !== null} onClick={optIn}>
                  {busy === 'optin' ? 'Turning on…' : 'Turn on business policies'}
                </button>
              </div>
            ) : null}

            {policies?.optedIn ? (
              <div className="ebay-grid">
                <PolicySelect label="SHIPPING POLICY" value={form.shipping} list={policies.fulfillment} onChange={(id) => setForm({ ...form, shipping: id })} />
                <PolicySelect label="PAYMENT POLICY" value={form.payment} list={policies.payment} onChange={(id) => setForm({ ...form, payment: id })} />
                <PolicySelect label="RETURN POLICY" value={form.returns} list={policies.returns} onChange={(id) => setForm({ ...form, returns: id })} />
              </div>
            ) : null}

            {noPolicies ? (
              <p className="market-warning">
                Some of your policies are missing on eBay. Create them in Seller Hub (Account, then Business policies), then press Refresh.
              </p>
            ) : null}

            <div className="ebay-address">
              <div className="row-2">
                <label className="field">SHIP FROM CITY
                  <input autoComplete="address-level2" maxLength={64} value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
                </label>
                <label className="field">STATE (E.G. PA)
                  <input autoComplete="address-level1" maxLength={64} value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} />
                </label>
              </div>
              <div className="row-2">
                <label className="field">POSTAL CODE
                  <input
                    inputMode="text"
                    autoComplete="postal-code"
                    maxLength={12}
                    value={form.postalCode}
                    onChange={(event) => setForm({ ...form, postalCode: event.target.value })}
                  />
                </label>
                <label className="field">COUNTRY (2 LETTERS)
                  <input maxLength={2} value={form.country} onChange={(event) => setForm({ ...form, country: event.target.value })} />
                </label>
              </div>
            </div>

            <div className="ebay-actions">
              <button className="btn btn-primary" type="button" disabled={busy !== null} onClick={save}>
                {busy === 'save' ? 'Saving…' : 'Save settings'}
              </button>
              <button className="btn" type="button" disabled={loadingPolicies} onClick={() => setPoliciesVersion((version) => version + 1)}>
                Refresh policies
              </button>
              {status.ready ? (
                <span className="pill pill-green"><img src="/assets/dot-green.svg" alt="" width={6} height={6} />Ready to publish</span>
              ) : (
                <span className="market-warning">{status.missing.join(' ')}</span>
              )}
            </div>
          </section>

          <section className="ebay-section">
            <h3>Your eBay listings</h3>
            {listingsError ? <p className="market-warning">Could not load your listings: {listingsError}</p> : null}
            {!listingsError && listings.length === 0 ? (
              <p className="market-reason">Nothing listed yet. Pick eBay in Publisher to list a card.</p>
            ) : null}
            {listings.map((listing) => {
              const pill = listingPill(listing.status);
              return (
                <div className="ebay-listing-row" key={listing.id}>
                  <div className="ebay-listing-info">
                    <strong>{listing.title}</strong>
                    <span className="cell-sub">
                      {money(listing.price)} · {listing.environment === 'sandbox' ? 'Sandbox · ' : ''}
                      {new Date(listing.publishedAt ?? listing.createdAt).toLocaleDateString()}
                    </span>
                    {listing.lastError && listing.status !== 'published' ? <span className="market-warning">{listing.lastError}</span> : null}
                  </div>
                  <div className="ebay-listing-actions">
                    <span className={pill.className}><img src={pill.dot} alt="" width={6} height={6} />{pill.label}</span>
                    {listing.url ? <a className="btn" href={listing.url} target="_blank" rel="noopener noreferrer">View on eBay ↗</a> : null}
                    {listing.status === 'published' ? (
                      <button className="btn btn-danger" type="button" disabled={endingId === listing.id} onClick={() => endListing(listing)}>
                        {endingId === listing.id ? 'Ending…' : 'End listing'}
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </section>

          <div className="ebay-actions">
            <button className="btn btn-danger" type="button" disabled={busy !== null} onClick={disconnect}>
              {busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect eBay'}
            </button>
          </div>
        </>
      ) : null}
    </article>
  );
}
