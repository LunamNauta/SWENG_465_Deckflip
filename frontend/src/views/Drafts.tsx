import { useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';

interface Draft {
  id: string;
  image: string;
  alt: string;
  badges: { tone: 'amber' | 'rose' | 'green'; label: string }[];
  title: string;
  saved: string;
  price: string;
  channels: string;
}

const INITIAL_DRAFTS: Draft[] = [
  {
    id: 'aang',
    image: '/assets/card-aang.png',
    alt: 'Avatar Aang listing photo',
    badges: [
      { tone: 'amber', label: 'Draft' },
      { tone: 'rose', label: 'Missing shipping' },
    ],
    title: 'Avatar Aang (Raised Foil) · Avatar: The Last Airbender (TLA)',
    saved: 'Magic: The Gathering · Saved 2 hours ago',
    price: '$4,900',
    channels: 'eBay · TCGplayer',
  },
  {
    id: 'luffy',
    image: '/assets/card-luffy.png',
    alt: 'Monkey D. Luffy listing photo',
    badges: [
      { tone: 'amber', label: 'Draft' },
      { tone: 'green', label: 'Ready to publish' },
    ],
    title: 'Monkey.D.Luffy (001) (Parallel) · Starter Deck EX: Gear 5 (ST-21)',
    saved: 'One Piece · Saved Yesterday',
    price: '$100',
    channels: 'eBay · TCGplayer',
  },
  {
    id: 'arceus',
    image: '/assets/card-arceus.png',
    alt: 'Arceus listing photo',
    badges: [
      { tone: 'amber', label: 'Draft' },
      { tone: 'rose', label: 'Needs description' },
    ],
    title: 'Arceus · XY116 · XY Promos',
    saved: 'Pokémon · Saved Sep 7',
    price: '$27',
    channels: 'eBay · TCGplayer',
  },
];

const DOTS = {
  amber: '/assets/dot-amber.svg',
  rose: '/assets/dot-rose.svg',
  green: '/assets/dot-green.svg',
};

export function Drafts() {
  const { open, toast } = useWorkspace();
  const [drafts, setDrafts] = useState(INITIAL_DRAFTS);

  return (
    <>
      <PageHeader
        title="Draft listings"
        subtitle="Finish saved listings and publish them to your connected marketplaces."
      />
      <div className="card draft-summary">
        <div className="count">
          <span className="pill pill-amber">
            <img src="/assets/dot-amber.svg" alt="" width={6} height={6} />
            <span>{drafts.length} unpublished</span>
          </span>
          Drafts are saved automatically for 30 days.
        </div>
        <button className="btn btn-primary" type="button" onClick={() => open('scanner')}>
          <img src="/assets/plus.svg" alt="" width={16} height={16} />Add Card
        </button>
      </div>
      <div className="draft-list">
        {drafts.map((draft) => (
          <article className="card draft" key={draft.id}>
            <img className="card-art" src={draft.image} alt={draft.alt} />
            <div className="draft-body">
              <div className="badges">
                {draft.badges.map((badge) => (
                  <span className={`pill pill-${badge.tone}`} key={badge.label}>
                    <img src={DOTS[badge.tone]} alt="" width={6} height={6} />
                    {badge.label}
                  </span>
                ))}
              </div>
              <h2>{draft.title}</h2>
              <p className="meta">{draft.saved}</p>
              <p className="meta"><span className="draft-price">{draft.price}</span>{draft.channels}</p>
            </div>
            <div className="draft-actions">
              <button className="btn btn-primary" type="button" onClick={() => open('publisher')}>Publish listing</button>
              <button className="btn" type="button" onClick={() => open('editor')}>
                <img src="/assets/edit.svg" alt="" width={16} height={16} />Edit draft
              </button>
              <button
                className="btn btn-danger"
                type="button"
                onClick={() => {
                  setDrafts((items) => items.filter((item) => item.id !== draft.id));
                  toast('Draft deleted.');
                }}
              >
                <img src="/assets/trash.svg" alt="" width={16} height={16} />Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
