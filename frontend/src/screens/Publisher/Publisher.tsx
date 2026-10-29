// Publisher screen: pick marketplaces and policies to cross-list a card (placeholder, publishing isn't wired up)
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';

interface Channel {
  id: string;
  name: string;
  rule: string;
  logo: string;
  markClass: string;
  on: boolean;
}

// MOCK DATA: made-up channels and rules. Publishing isn't wired up
const INITIAL_CHANNELS: Channel[] = [
  { id: 'ebay', name: 'eBay Stores', rule: 'Rule: Adjust price +3%', logo: '/assets/ebay.png', markClass: 'mark ebay sm', on: true },
  { id: 'tcg', name: 'TCGplayer Direct', rule: 'Rule: Real-time inventory sync', logo: '/assets/tcgplayer.png', markClass: 'mark tcg sm', on: true },
  { id: 'cardmarket', name: 'CardMarket EU', rule: 'Rule: Standard Euro pricing', logo: '/assets/cardmarket.png', markClass: 'mark sm', on: false },
  { id: 'depop', name: 'Depop Social', rule: 'Rule: Auto-post stories', logo: '/assets/depop.png', markClass: 'mark depop sm', on: true },
];

export function Publisher() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const [channels, setChannels] = useState(INITIAL_CHANNELS);
  const [auction, setAuction] = useState(true);
  const selected = channels.filter((channel) => channel.on).length;

  return (
    <>
      <PageHeader
        title="Cross-Listing Publisher"
        subtitle="Instantly publish active listings across globally synchronized target marketplaces."
      />
      <div className="publish">
        <section className="panel">
          <h2>Select Target Channels</h2>
          {channels.map((channel) => (
            <button
              key={channel.id}
              className={channel.on ? 'channel is-on' : 'channel'}
              type="button"
              aria-pressed={channel.on}
              onClick={() => setChannels((items) => items.map((item) => (
                item.id === channel.id ? { ...item, on: !item.on } : item
              )))}
            >
              <span className="channel-main">
                <span className={channel.markClass}><img src={channel.logo} alt="" /></span>
                <span><strong>{channel.name}</strong><span>{channel.rule}</span></span>
              </span>
              <span className="check">{channel.on ? '✓' : ''}</span>
            </button>
          ))}
          <div className="auction">
            <div className="auction-top">
              <span>eBay Auction Format</span>
              <button
                className={auction ? 'toggle is-on' : 'toggle'}
                type="button"
                aria-pressed={auction}
                aria-label="eBay auction format"
                onClick={() => setAuction((on) => !on)}
              >
                <img src="/assets/toggle.svg" alt="" width={42} height={22} />
                <i />
              </button>
            </div>
            <div className="row-2">
              <label className="field">STARTING BID<input defaultValue="$90.00" /></label>
              <label className="field">RESERVE PRICE<input defaultValue="$110.00" /></label>
            </div>
          </div>
        </section>
        <section className="panel">
          <h2>Fulfillment &amp; Policy Drawer</h2>
          <label className="field">DOMESTIC SHIPPING POLICY
            <span className="select-wrap">
              <select defaultValue="USPS Ground Tracked ($4.99)">
                <option>USPS Ground Tracked ($4.99)</option>
                <option>USPS Priority</option>
              </select>
              <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
            </span>
          </label>
          <label className="field">RETURN RESOLUTION
            <span className="select-wrap">
              <select defaultValue="No Returns Accepted (Collectible item)">
                <option>No Returns Accepted (Collectible item)</option>
                <option>14-day returns</option>
              </select>
              <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
            </span>
          </label>
          <label className="field">PACKAGING PRESETS
            <span className="select-wrap">
              <select defaultValue="Rigid TopLoader + Bubble Mailer">
                <option>Rigid TopLoader + Bubble Mailer</option>
                <option>Team bag only</option>
              </select>
              <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
            </span>
          </label>
          <div className="form-actions" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
            <button
              className="btn btn-primary btn-lg"
              type="button"
              onClick={() => toast(`Published to ${selected} store${selected === 1 ? '' : 's'}.`)}
            >
              Publish to {selected} Selected Store{selected === 1 ? '' : 's'}
            </button>
            <button className="btn" type="button" onClick={() => navigate('/drafts')}>Cancel &amp; Retain Drafts</button>
          </div>
        </section>
      </div>
    </>
  );
}
