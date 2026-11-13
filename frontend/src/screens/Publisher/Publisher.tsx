// Publisher screen: pick one of the user's draft cards and the marketplaces to cross-list it on.
// Publishing saves the card as 'published' with those sites, which the Overview then shows
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { apiRequest } from '../../api/apiHelper';
import { errorMessage } from '../../util/errorHelpers';
import type { Inventory as InventoryRecord } from '../../types/inventories';
import { clearPublishCard, readPublishCard } from '../../util/publishState';

interface Channel {
  id: string;
  name: string;
  site: string; // What gets stored in the card's sites
  rule: string;
  logo: string;
  markClass: string;
  on: boolean;
}

// A draft card with the fields PUT /api/inventory/me takes. That route replaces the whole card, so every field is sent back
interface DraftCard {
  cardId: number;
  cardName: string;
  setName: string;
  cardNumber: string;
  printing: string;
  cardImage: string;
  game: string;
  grade: string;
  price: number | null;
  cardStatus: string;
  sites: string[];
}

// MOCK DATA: the rule text is made up. Only which channels are selected is saved (as the card's sites)
const INITIAL_CHANNELS: Channel[] = [
  { id: 'ebay', name: 'eBay Stores', site: 'eBay', rule: 'Rule: Adjust price +3%', logo: '/assets/ebay.png', markClass: 'mark ebay sm', on: true },
  { id: 'tcg', name: 'TCGplayer Direct', site: 'TCGplayer', rule: 'Rule: Real-time inventory sync', logo: '/assets/tcgplayer.png', markClass: 'mark tcg sm', on: true },
  { id: 'cardmarket', name: 'CardMarket EU', site: 'CardMarket', rule: 'Rule: Standard Euro pricing', logo: '/assets/cardmarket.png', markClass: 'mark sm', on: false },
  { id: 'depop', name: 'Depop Social', site: 'Depop', rule: 'Rule: Auto-post stories', logo: '/assets/depop.png', markClass: 'mark depop sm', on: true },
];

// GET /api/inventory/me answers 404 with this message until the user has saved their first card. That's an empty list, not an error
const isNoInventory = (message: string): boolean => message.toLowerCase().includes('no inventory yet');

export function Publisher() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const [channels, setChannels] = useState(INITIAL_CHANNELS);
  const [auction, setAuction] = useState(true);
  const [drafts, setDrafts] = useState<DraftCard[]>([]);
  const [selectedCard, setSelectedCard] = useState(0); // Index into drafts
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedChannels = channels.filter((channel) => channel.on);
  const selected = selectedChannels.length;
  const card: DraftCard | undefined = drafts[selectedCard];

  useEffect(() => {
    let cancelled = false;
    // One inventory row per user, holding a parallel array per field, so card i is index i of each array
    apiRequest<InventoryRecord>('/api/inventory/me')
      .then((inventory) => {
        if (cancelled) return;
        const found: DraftCard[] = [];
        inventory?.cardId?.forEach((id, i) => {
          const cardStatus = (inventory.status?.[i] ?? 'draft').toLowerCase();
          if (cardStatus !== 'draft') return;
          found.push({
            cardId: Number(id),
            cardName: inventory.cardName?.[i] ?? '',
            setName: inventory.setName?.[i] ?? '',
            cardNumber: inventory.cardNumber?.[i] ?? '',
            printing: inventory.printing?.[i] ?? '',
            cardImage: inventory.cardImage?.[i] ?? '',
            game: inventory.game?.[i] ?? 'Pokemon',
            grade: inventory.grade?.[i] ?? '',
            price: inventory.value?.[i] ?? null,
            cardStatus,
            sites: inventory.sites?.[i] ?? [],
          });
        });
        // Open on the card the user just priced, if it's still a draft
        const wanted = readPublishCard();
        const index = found.findIndex((draft) => draft.cardId === wanted);
        setDrafts(found);
        setSelectedCard(index >= 0 ? index : 0);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = errorMessage(err);
        if (!isNoInventory(message)) setLoadError(message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function publish() {
    if (!card || selected === 0 || saving) return;
    setSaving(true);
    try {
      // The route answers null when the card isn't in the inventory
      const saved = await apiRequest<InventoryRecord | null>(
        '/api/inventory/me',
        'PUT',
        { 'Content-Type': 'application/json' },
        {
          ...card,
          cardStatus: 'published',
          sites: selectedChannels.map((channel) => channel.site),
        },
      );
      if (!saved) throw new Error('That card is no longer in your inventory.');
      clearPublishCard(); // TODO: remove?
      setDrafts((items) => items.filter((_, i) => i !== selectedCard));
      setSelectedCard(0);
      toast(`${card.cardName} published to ${selected} store${selected === 1 ? '' : 's'}.`);
    } catch (err) {
      toast(`Could not publish: ${errorMessage(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Cross-Listing Publisher"
        subtitle="Instantly publish active listings across globally synchronized target marketplaces."
      />
      <div className="publish">
        <section className="panel">
          <h2>Select Card</h2>
          {loadError ? <p className="trend-empty">Could not load inventory: {loadError}</p> : null}
          {loading ? <p className="trend-empty">Loading drafts…</p> : null}
          {!loading && !loadError && drafts.length === 0 ? (
            <p className="trend-empty">No drafts to publish. Add a card first.</p>
          ) : null}
          {drafts.length > 0 ? (
            <label className="field">CARD TO PUBLISH
              <span className="select-wrap">
                <select value={selectedCard} onChange={(event) => setSelectedCard(Number(event.target.value))}>
                  {drafts.map((draft, index) => (
                    <option key={`${draft.cardId}-${index}`} value={index}>
                      {draft.cardName} · {draft.setName}{draft.cardNumber ? ` · ${draft.cardNumber}` : ''}
                    </option>
                  ))}
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
          ) : null}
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
              disabled={saving || !card || selected === 0}
              onClick={publish}
            >
              {saving ? 'Publishing…' : `Publish to ${selected} Selected Store${selected === 1 ? '' : 's'}`}
            </button>
            <button className="btn" type="button" onClick={() => navigate('/drafts')}>Cancel &amp; Retain Drafts</button>
          </div>
        </section>
      </div>
    </>
  );
}
