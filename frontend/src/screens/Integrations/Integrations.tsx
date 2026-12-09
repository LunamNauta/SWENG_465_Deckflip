// Integrations screen: connect marketplace storefronts and payments. eBay (EbayIntegration.tsx) and Stripe payments
// (PaymentsIntegration.tsx) are real. The other marketplaces aren't built yet
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Collapsible } from '../../components/Collapsible';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { EbayIntegration } from './EbayIntegration';
import { PaymentsIntegration } from './PaymentsIntegration';

interface ComingSoon {
  name: string;
  blurb: string;
  logo: string;
  markClass: string;
}

// Not built yet. Shown so it's clear they're planned, with nothing that pretends to connect
const COMING_SOON: ComingSoon[] = [
  { name: 'TCGplayer', blurb: 'Reach the largest TCG buyer network', logo: '/assets/tcgplayer.png', markClass: 'mark tcg' },
  { name: 'CardMarket', blurb: 'Expand listings across Europe', logo: '/assets/cardmarket.png', markClass: 'mark' },
  { name: 'Depop', blurb: 'List collectibles to a social audience', logo: '/assets/depop.png', markClass: 'mark depop' },
];

export function Integrations() {
  const { toast } = useUi();
  const [params, setParams] = useSearchParams();
  const outcome = params.get('ebay');
  const message = params.get('message');
  // Stripe sends the seller back as /integrations?payments=return (or ?payments=refresh). Kept in state so clearing it from the address doesn't lose it
  const [paymentsReturn] = useState(() => params.get('payments'));

  // eBay sends the seller back here as /integrations?ebay=connected (or ?ebay=error&message=...). Say what happened,
  // then clear it from the address, so refreshing the page doesn't say it again
  useEffect(() => {
    if (outcome === null) return;
    if (outcome === 'connected') toast('eBay connected.');
    else toast(`Could not connect eBay: ${message ?? 'something went wrong.'}`);
    setParams({}, { replace: true });
  }, [outcome, message, toast, setParams]);

  // Same for Stripe: the panel says what happened, this only clears the address
  useEffect(() => {
    if (paymentsReturn !== null) setParams({}, { replace: true });
  }, [paymentsReturn, setParams]);

  return (
    <>
      <PageHeader
        title="Marketplace integrations"
        subtitle="Connect storefronts to list your cards, and a payment account so buyers can pay you."
      />
      <div className="integrations">
        <PaymentsIntegration startOpen={paymentsReturn !== null} returnedFrom={paymentsReturn} />
        <EbayIntegration startOpen={outcome !== null} />
        {COMING_SOON.map((platform) => (
          <Collapsible
            key={platform.name}
            className="card platform-item"
            title={platform.name}
            subtitle={platform.blurb}
            lead={<span className={platform.markClass}><img src={platform.logo} alt="" /></span>}
            meta={<span className="pill">Coming soon</span>}
          >
            <p className="market-reason">{platform.name} isn't available in Deckflip yet. Nothing here connects to it.</p>
            <button className="btn connect" type="button" disabled>Not available yet</button>
          </Collapsible>
        ))}
      </div>
    </>
  );
}
