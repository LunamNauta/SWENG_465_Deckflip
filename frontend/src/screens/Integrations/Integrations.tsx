// Integrations screen (hidden for now): connect marketplace storefronts (placeholder data for now)
import { useState } from 'react';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';

type Connection = 'disconnected' | 'connected' | 'failed';

interface Platform {
  name: string;
  blurb: string;
  logo: string;
  markClass: string;
  status: Connection;
}

// MOCK DATA: made-up connection states. Nothing connects to a storefront yet
const INITIAL_PLATFORMS: Platform[] = [
  { name: 'CardMarket', blurb: 'Expand listings across Europe', logo: '/assets/cardmarket.png', markClass: 'mark', status: 'disconnected' },
  { name: 'eBay', blurb: 'Sync auctions and Buy It Now listings', logo: '/assets/ebay.png', markClass: 'mark ebay', status: 'connected' },
  { name: 'TCGplayer', blurb: 'Reach the largest TCG buyer network', logo: '/assets/tcgplayer.png', markClass: 'mark tcg', status: 'connected' },
  { name: 'Depop', blurb: 'List collectibles to a social audience', logo: '/assets/depop.png', markClass: 'mark depop', status: 'failed' },
];

function statusLabel(status: Connection) {
  if (status === 'connected') return 'Connected';
  if (status === 'failed') return 'Connection failed';
  return 'Not connected';
}

function statusPill(status: Connection) {
  if (status === 'connected') return 'pill pill-green';
  if (status === 'failed') return 'pill pill-rose';
  return 'pill';
}

function statusDot(status: Connection) {
  if (status === 'connected') return '/assets/dot-green.svg';
  if (status === 'failed') return '/assets/dot-rose.svg';
  return '/assets/dot-muted.svg';
}

export function Integrations() {
  const { toast } = useUi();
  const [platforms, setPlatforms] = useState(INITIAL_PLATFORMS);

  function connect(name: string) {
    const current = platforms.find((platform) => platform.name === name);
    if (current?.status === 'connected') {
      toast(`${name} connection is active.`);
      return;
    }
    setPlatforms((items) => items.map((platform) => (
      platform.name === name ? { ...platform, status: 'connected' } : platform
    )));
    toast(`${name} is connected.`);
  }

  return (
    <>
      <PageHeader
        title="Marketplace integrations"
        subtitle="Connect storefronts and manage payout routing from one place."
      />
      <div className="card-grid">
        {platforms.map((platform) => (
          <article
            key={platform.name}
            className={platform.status === 'failed' ? 'card platform is-failed' : 'card platform'}
          >
            <div className="platform-top">
              <div className={platform.markClass}><img src={platform.logo} alt="" /></div>
              <span className={statusPill(platform.status)}>
                <img src={statusDot(platform.status)} alt="" width={6} height={6} />
                {statusLabel(platform.status)}
              </span>
            </div>
            <div>
              <h2>{platform.name}</h2>
              <p>{platform.blurb}</p>
            </div>
            <button
              className={platform.status === 'failed' ? 'btn btn-danger connect' : 'btn connect'}
              type="button"
              onClick={() => connect(platform.name)}
            >
              {platform.status === 'connected' ? 'Manage connection' : platform.status === 'failed' ? 'Retry connection' : 'Connect platform'}
            </button>
          </article>
        ))}
      </div>
    </>
  );
}
