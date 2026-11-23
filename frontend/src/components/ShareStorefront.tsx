// A button that copies a seller's storefront link. Used on Overview (your own) and on every storefront page.
// Copying can be refused (an older browser, or a page not served over https or localhost), so the link is then shown
// in a box, selected, for the user to copy themselves
import { useState } from 'react';
import { useUi } from './UiContext';
import { storefrontUrl } from '../util/storefronts';

export function ShareStorefront({ username, label }: { username: string; label: string }) {
  const { toast } = useUi();
  const [showLink, setShowLink] = useState(false);
  const url = storefrontUrl(username);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setShowLink(false);
      toast('Storefront link copied.');
    }
    catch {
      setShowLink(true);
    }
  }

  return (
    <div className="share-link">
      <button className="btn" type="button" onClick={copy}>{label}</button>
      {showLink ? (
        <input
          className="share-link-input"
          type="text"
          readOnly
          value={url}
          aria-label="Storefront link to copy"
          autoFocus
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
    </div>
  );
}
