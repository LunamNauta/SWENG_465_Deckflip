// Small pieces that tell the user what is happening: loading skeletons, empty states, inline notices, a spinner
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="spinner" role={label ? 'status' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />
  );
}

export function Skeleton({ width, height = 14, round = false }: { width?: number | string; height?: number | string; round?: boolean }) {
  return <span className={round ? 'skeleton is-round' : 'skeleton'} style={{ width, height }} aria-hidden="true" />;
}

// Placeholder rows shaped like the real list rows, so the page does not jump when the data arrives
export function SkeletonRows({ count = 4, thumb = true, label = 'Loading' }: { count?: number; thumb?: boolean; label?: string }) {
  return (
    <div className="skeleton-rows" role="status" aria-label={label}>
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          {thumb ? <Skeleton width={46} height={64} /> : null}
          <div className="skeleton-lines">
            <Skeleton width="42%" height={14} />
            <Skeleton width="26%" height={11} />
          </div>
          <Skeleton width={72} height={24} />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ icon = 'box', title, children, action }: { icon?: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-mark"><Icon name={icon} size={26} /></span>
      <h2>{title}</h2>
      {children ? <p>{children}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export type NoticeTone = 'error' | 'warning' | 'success' | 'info';

const NOTICE_ICON: Record<NoticeTone, IconName> = {
  error: 'alert-circle',
  warning: 'alert',
  success: 'check-circle',
  info: 'info',
};

export function Notice({ tone = 'info', title, children, action }: { tone?: NoticeTone; title?: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <Icon name={NOTICE_ICON[tone]} size={18} />
      <div className="notice-copy">
        {title ? <strong>{title}</strong> : null}
        {children ? <p>{children}</p> : null}
      </div>
      {action ? <div className="notice-action">{action}</div> : null}
    </div>
  );
}
