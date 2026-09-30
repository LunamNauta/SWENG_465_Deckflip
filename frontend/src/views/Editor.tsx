import { useState } from 'react';
import type { FormEvent } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';

const TAGS = [
  { id: 'foil', label: 'Holographic Foil', className: 'tag foil', dot: '/assets/dot-purple.svg' },
  { id: 'art', label: 'Full Art / Alternate Art', className: 'tag art', dot: '/assets/dot-cyan.svg' },
  { id: 'first', label: 'First Edition Print', className: 'tag', dot: '' },
];

export function Editor() {
  const { open, toast } = useWorkspace();
  const [activeTags, setActiveTags] = useState<Record<string, boolean>>({ foil: true, art: true, first: false });

  function save(event: FormEvent) {
    event.preventDefault();
    toast('Draft saved.');
    open('drafts');
  }

  return (
    <>
      <PageHeader
        title="Card Attribute Editor"
        subtitle="Refine grading, print variation, and physical attributes for absolute pricing precision."
      />
      <div className="editor">
        <section className="panel">
          <h2>Card Identification Preview</h2>
          <div className="art-frame"><img src="/assets/card-luffy.png" alt="Recognized Monkey D. Luffy card" /></div>
          <div className="spec"><span>Recognized Card</span><strong>Monkey.D.Luffy (Parallel)</strong></div>
          <div className="spec"><span>Game System</span><strong>One Piece Card Game</strong></div>
          <div className="spec"><span>Foil Integrity</span><strong>Full-Art Texture Holo</strong></div>
        </section>
        <form className="panel" onSubmit={save}>
          <h2 className="lg">Physical &amp; Grading Attributes</h2>
          <div className="stack">
            <label className="field">CARD NAME<input defaultValue="Monkey.D.Luffy (ST21-001)" /></label>
            <label className="field">EXPANSION SET
              <span className="select-wrap">
                <select defaultValue="Starter Deck EX: Gear 5 (ST-21)">
                  <option>Starter Deck EX: Gear 5 (ST-21)</option>
                  <option>OP05</option>
                </select>
                <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
              </span>
            </label>
            <div className="field">
              <span className="field-label">PRINT VARIATIONS</span>
              <div className="tags">
                {TAGS.map((tag) => (
                  <button
                    key={tag.id}
                    className={activeTags[tag.id] ? `${tag.className} is-on` : tag.className}
                    type="button"
                    onClick={() => setActiveTags((current) => ({ ...current, [tag.id]: !current[tag.id] }))}
                  >
                    {tag.dot ? <img src={tag.dot} alt="" width={6} height={6} /> : null} {tag.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="row-2">
              <label className="field">CARD LANGUAGE
                <span className="select-wrap">
                  <select defaultValue="Japanese (JP)">
                    <option>Japanese (JP)</option>
                    <option>English (EN)</option>
                  </select>
                  <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
                </span>
              </label>
              <label className="field">GRADING AUTHORITY
                <span className="select-wrap">
                  <select defaultValue="PSA (Professional Sports Authenticator)">
                    <option>PSA (Professional Sports Authenticator)</option>
                    <option>BGS</option>
                    <option>CGC</option>
                  </select>
                  <img src="/assets/chevron-sm.svg" alt="" width={14} height={14} />
                </span>
              </label>
            </div>
            <div className="row-2">
              <label className="field">CERTIFIED GRADE<input defaultValue="PSA 10 (Gem Mint)" /></label>
              <label className="field">CERTIFICATE SERIAL NUMBER<input defaultValue="9284710492" /></label>
            </div>
          </div>
          <div className="form-actions">
            <button className="btn btn-danger" type="button" onClick={() => open('drafts')}>Discard Draft</button>
            <div className="group">
              <button className="btn" type="submit">Save Draft</button>
              <button className="btn btn-primary" type="button" onClick={() => open('pricing')}>Proceed to Pricing</button>
            </div>
          </div>
        </form>
      </div>
    </>
  );
}
