// Integrations screen: connect marketplace storefronts. eBay is real (EbayIntegration.tsx). The others aren't built yet
import { useEffect } from 'react';
import { useSearchParams } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { EbayIntegration } from './EbayIntegration';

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

  // eBay sends the seller back here as /integrations?ebay=connected (or ?ebay=error&message=...). Say what happened,
  // then clear it from the address, so refreshing the page doesn't say it again
  useEffect(() => {
    if (outcome === null) return;
    if (outcome === 'connected') toast('eBay connected.');
    else toast(`Could not connect eBay: ${message ?? 'something went wrong.'}`);
    setParams({}, { replace: true });
  }, [outcome, message, toast, setParams]);

  return (
    <>
      <PageHeader
        title="Marketplace integrations"
        subtitle="Connect storefronts so you can list your cards from one place."
      />
      <div className="integrations">
        <EbayIntegration />
        <div className="card-grid integrations-soon">
          {COMING_SOON.map((platform, index) => (
            <article key={platform.name} className="card platform" style={{ '--i': index } as React.CSSProperties}>
              <div className="platform-top">
                <div className={platform.markClass}><img src={platform.logo} alt="" /></div>
                <span className="pill">Coming soon</span>
              </div>
              <div>
                <h2>{platform.name}</h2>
                <p>{platform.blurb}</p>
              </div>
              <button className="btn connect" type="button" disabled>Not available yet</button>
            </article>
          ))}
        </div>
      </div>
    </>
  );
}
