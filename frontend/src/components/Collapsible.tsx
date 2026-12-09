// A section whose body opens and closes under a heading, so a long page can show only what the user is working on.
// The heading holds one button that toggles it, which is the standard accordion pattern for keyboards and screen readers:
// the button says whether it's expanded (aria-expanded) and points at the body (aria-controls).
// The body stays mounted while closed, so a half-filled form or a loaded list isn't lost. It's hidden from sight, Tab and
// screen readers with `visibility: hidden` (see .collapse-panel in screens.css), not just squashed to no height.
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';

interface CollapsibleProps {
  title: string;
  subtitle?: string;
  lead?: ReactNode;        // Shown before the title, e.g. a logo. Decorative, so give it aria-hidden or an empty alt
  meta?: ReactNode;        // Shown before the chevron, e.g. status pills. Read as part of the button's name
  headingLevel?: 2 | 3;    // Match the page's heading outline: 2 for a page section, 3 inside one
  defaultOpen?: boolean;   // Only read when the section first appears. After that the user decides
  className?: string;
  children: ReactNode;
}

export function Collapsible({ title, subtitle, lead, meta, headingLevel = 2, defaultOpen = false, className, children }: CollapsibleProps) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  const buttonId = `${id}-button`;
  const panelId = `${id}-panel`;
  const Heading = headingLevel === 2 ? 'h2' : 'h3';

  return (
    <section className={['collapse-item', open ? 'is-open' : '', className ?? ''].filter(Boolean).join(' ')}>
      <Heading className="collapse-heading">
        <button id={buttonId} className="collapse-trigger" type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((now) => !now)}>
          {lead ? <span className="collapse-lead">{lead}</span> : null}
          <span className="collapse-title">
            <span className="collapse-name">{title}</span>
            {subtitle ? <span className="collapse-sub">{subtitle}</span> : null}
          </span>
          {meta ? <span className="collapse-meta">{meta}</span> : null}
          <Icon name="chevron-down" size={18} className="collapse-chevron" />
        </button>
      </Heading>
      <div id={panelId} className={open ? 'collapse-panel is-open' : 'collapse-panel'} role="region" aria-labelledby={buttonId}>
        <div className="collapse-clip">
          <div className="collapse-body">{children}</div>
        </div>
      </div>
    </section>
  );
}
