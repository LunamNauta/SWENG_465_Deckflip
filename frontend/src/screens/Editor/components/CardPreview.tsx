// The picture and summary of the card being edited: the catalog's image once the exact card is picked, otherwise the
// photo of it from the scanner. When both exist the scanned photo stays as a small inset, to check the match by eye
import { Icon } from '../../../components/Icon';
import { largeImage } from '../../../util/cardImage';
import { isGraded, versionLabel } from '../../../util/scanEntries';
import type { EditorEntry } from '../../../util/scanEntries';

interface CardPreviewProps {
  entry: EditorEntry;
  compact?: boolean; // Smaller, for a card inside the list of scanned cards
}

export function CardPreview({ entry, compact = false }: CardPreviewProps) {
  const { card, picked, scan } = entry;
  const photo = scan?.thumbnail;

  return (
    <div className={compact ? 'card-preview is-compact' : 'card-preview'}>
      <div className="art-frame">
        {picked?.imageUrl
          ? <img className="is-card" src={largeImage(picked.imageUrl)} alt={picked.fullName} />
          : photo
            ? <img className="is-card" src={photo} alt="Your scanned card" />
            : (
              <div className="art-empty">
                <Icon name="image" size={30} />
                <span>Pick a card and it shows up here</span>
              </div>
            )}
        {picked?.imageUrl && photo ? (
          <figure className="scan-chip">
            <img src={photo} alt="Your scanned card" />
            <figcaption>Your photo</figcaption>
          </figure>
        ) : null}
      </div>
      <div className="spec"><span>Card</span><strong>{card.cardName || '—'}</strong></div>
      <div className="spec"><span>Game System</span><strong>{card.game}</strong></div>
      <div className="spec"><span>Set / Number</span><strong>{[card.setName, picked ? versionLabel(picked) : ''].filter(Boolean).join(' · ') || '—'}</strong></div>
      <div className="spec"><span>Printing</span><strong>{picked ? card.printing : '—'}</strong></div>
      <div className="spec"><span>Condition</span><strong>{isGraded(entry) ? `${card.gradingAuthority} ${card.grade}`.trim() : card.condition}</strong></div>
    </div>
  );
}
