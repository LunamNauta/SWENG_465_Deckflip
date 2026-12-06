// The payments panel on the Integrations screen: connect a Stripe account so buyers can pay for accepted offers in Deckflip.
// Stripe collects the seller's identity and bank details on its own pages, so Deckflip never sees them. Connecting leaves the
// app and Stripe sends the browser back to /integrations?payments=return (or ?payments=refresh when its link ran out),
// which Integrations.tsx passes in as returnedFrom. Whether the account is ready is always asked of the backend, which asks
// Stripe, since coming back from Stripe's form doesn't mean the seller finished it.
import { useEffect, useState } from 'react';
import { getPaymentAccount, getPaymentDashboardUrl, getPaymentSetupUrl } from '../../api/paymentsApi';
import { Collapsible } from '../../components/Collapsible';
import { Notice, Skeleton } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { useUi } from '../../components/UiContext';
import type { PaymentAccount } from '../../types/payments';
import { errorMessage } from '../../util/errorHelpers';

interface Props {
  startOpen?: boolean;
  returnedFrom?: string | null; // 'return' or 'refresh' when Stripe just sent the seller back
}

export function PaymentsIntegration({ startOpen = false, returnedFrom = null }: Props) {
  const { toast } = useUi();
  const [account, setAccount] = useState<PaymentAccount | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'setup' | 'dashboard' | null>(null);

  useEffect(() => {
    let cancelled = false;
    getPaymentAccount()
      .then((loaded) => {
        if (cancelled) return;
        setAccount(loaded);
        if (returnedFrom === 'return') {
          toast(loaded.ready ? 'Payments are ready. Buyers can now pay you for accepted offers.' : 'Stripe still needs a few details. Press Continue setup to finish.');
        }
        else if (returnedFrom === 'refresh') {
          toast('That Stripe link ran out. Press Continue setup to get a new one.');
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [returnedFrom, toast]);

  // Sends the browser to Stripe. The address works once and expires in minutes, so it's asked for at the click
  async function openStripe(which: 'setup' | 'dashboard') {
    setBusy(which);
    try {
      window.location.assign(await (which === 'setup' ? getPaymentSetupUrl() : getPaymentDashboardUrl()));
    }
    catch (err) {
      toast(`Could not open Stripe: ${errorMessage(err)}`);
      setBusy(null);
    }
  }

  return (
    <Collapsible
      className="card payments-panel"
      defaultOpen={startOpen}
      title="Get paid in Deckflip"
      subtitle="Let buyers pay for accepted offers by card. Payouts go to your bank through Stripe."
      lead={<span className="mark payments" aria-hidden="true"><Icon name="lock" size={22} /></span>}
      meta={
        <>
          {account === null ? <span className="pill">{loadError ? 'Unavailable' : 'Checking…'}</span> : null}
          {account && !account.available ? <span className="pill pill-rose"><span className="pill-dot" />Not set up on this server</span> : null}
          {account?.available && account.ready ? <span className="pill pill-green"><span className="pill-dot" />Ready for payments</span> : null}
          {account?.available && account.connected && !account.ready ? <span className="pill pill-amber">Finish setup</span> : null}
          {account?.available && !account.connected ? <span className="pill">Not connected</span> : null}
        </>
      }
    >
      {account === null && !loadError ? (
        <div className="skeleton-lines" role="status" aria-label="Checking your payment account">
          <Skeleton width="45%" height={16} /><Skeleton width="80%" height={12} />
        </div>
      ) : null}

      {loadError ? <Notice tone="error" title="Could not load your payment account">{loadError}</Notice> : null}

      {account && !account.available ? (
        <Notice tone="info" title="Card payments aren't set up on this server yet">
          Whoever runs Deckflip needs to add the Stripe keys to the backend. Until then, use the messages on each offer to agree on another way to pay.
        </Notice>
      ) : null}

      {account?.available ? (
        <div className="payments-body">
          {account.ready ? (
            <Notice tone="success" title="You can be paid in Deckflip">
              When you accept an offer, the buyer gets a Pay button. The money goes to your Stripe account, and Stripe pays it out to your bank.
            </Notice>
          ) : account.connected ? (
            <Notice tone="warning" title="Stripe needs a few more details">
              Your account isn't ready to receive money yet. Continue where you left off. Buyers can't pay you in Deckflip until it's done.
            </Notice>
          ) : (
            <p className="market-reason">
              Connect a Stripe account and buyers can pay you right on Deckflip once you accept their offer. Stripe asks for your identity and
              bank details on its own page, so Deckflip never sees them or your buyers' card numbers.
            </p>
          )}

          <p className="cell-sub payments-fee">
            {account.feePercent > 0
              ? `Deckflip keeps ${account.feePercent}% of each sale. Stripe's own processing fees are taken from the platform's share, not yours.`
              : 'Deckflip takes no fee on sales.'}
          </p>

          <div className="ebay-actions">
            {account.ready ? (
              <button className="btn" type="button" disabled={busy !== null} onClick={() => openStripe('dashboard')}>
                {busy === 'dashboard' ? 'Opening…' : 'Open Stripe dashboard'}
                <Icon name="external" size={14} />
              </button>
            ) : (
              <button className="btn btn-primary connect" type="button" disabled={busy !== null} onClick={() => openStripe('setup')}>
                {busy === 'setup' ? 'Opening Stripe…' : account.connected ? 'Continue setup' : 'Set up payments'}
              </button>
            )}
          </div>
        </div>
      ) : null}
    </Collapsible>
  );
}
