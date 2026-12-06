// App-wide UI: toasts, the confirm / help / notifications dialogs and the current page title.
// Screens open them with useUi(). The provider sits above the routes, so a toast stays up when the page changes
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import type { IconName } from './Icon';
import { EmptyState } from './Feedback';

export type ToastKind = 'success' | 'error' | 'info';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
}

interface UiValue {
  // The kind is worked out from the message when it isn't given: "Could not save…" is an error, "Draft deleted." a success
  toast: (message: string, kind?: ToastKind) => void;
  help: (title: string, copy: string) => void;
  notify: () => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  page: string; // Title of the screen on show, for the phone's top bar
  setPage: (title: string) => void;
}

const UiContext = createContext<UiValue | null>(null);

export function useUi(): UiValue {
  const value = useContext(UiContext);
  if (!value) throw new Error('useUi must be used inside UiProvider');
  return value;
}

const ERROR_WORDS = /\b(could not|couldn't|can't|cannot|failed|failure|error|unable|invalid|denied|expired|not allowed|isn't|wasn't)\b/i;
const SUCCESS_WORDS = /\b(saved|deleted|published|connected|disconnected|updated|ended|removed|added|copied|uploaded|signed|done|created)\b/i;

export function toastKind(message: string): ToastKind {
  if (ERROR_WORDS.test(message)) return 'error';
  if (SUCCESS_WORDS.test(message)) return 'success';
  return 'info';
}

const TOAST_ICON: Record<ToastKind, IconName> = {
  success: 'check-circle',
  error: 'alert-circle',
  info: 'info',
};

const MAX_TOASTS = 3;
const LEAVE_MS = 220;

interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
  leaving: boolean;
}

function Toast({ item, onClose }: { item: ToastItem; onClose: (id: number) => void }) {
  const timer = useRef<number | undefined>(undefined);
  const lifetime = item.kind === 'error' ? 7000 : 4000;

  const start = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => onClose(item.id), lifetime);
  }, [item.id, lifetime, onClose]);
  const pause = useCallback(() => window.clearTimeout(timer.current), []);

  useEffect(() => {
    start();
    return pause;
  }, [start, pause]);

  return (
    <div
      className={`toast toast-${item.kind}${item.leaving ? ' is-leaving' : ''}`}
      role={item.kind === 'error' ? 'alert' : undefined}
      onMouseEnter={pause}
      onMouseLeave={start}
      onFocus={pause}
      onBlur={start}
    >
      <Icon name={TOAST_ICON[item.kind]} size={18} />
      <p>{item.text}</p>
      <button className="toast-close" type="button" aria-label="Dismiss" onClick={() => onClose(item.id)}>
        <Icon name="x" size={14} />
      </button>
    </div>
  );
}

// Close a dialog when the dark area around it is clicked
function closeOnBackdrop(event: React.MouseEvent<HTMLDialogElement>) {
  if (event.target === event.currentTarget) event.currentTarget.close();
}

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [page, setPage] = useState('');
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTitle, setHelpTitle] = useState('Help');
  const [helpCopy, setHelpCopy] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const [asking, setAsking] = useState<{ options: ConfirmOptions; resolve: (answer: boolean) => void } | null>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((items) => items.map((item) => (item.id === id ? { ...item, leaving: true } : item)));
    window.setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), LEAVE_MS);
  }, []);

  const toast = useCallback((message: string, kind?: ToastKind) => {
    const resolved = kind ?? toastKind(message);
    setToasts((items) => {
      // The same message twice in a row (a double click) shows once
      if (items.some((item) => item.text === message && !item.leaving)) return items;
      const next = [...items, { id: nextId.current++, text: message, kind: resolved, leaving: false }];
      return next.slice(-MAX_TOASTS);
    });
  }, []);

  const help = useCallback((title: string, copy: string) => {
    setHelpTitle(title);
    setHelpCopy(copy);
    setHelpOpen(true);
  }, []);

  const notify = useCallback(() => setNoticeOpen(true), []);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setAsking((current) => {
          current?.resolve(false);
          return { options, resolve };
        });
      }),
    [],
  );

  useEffect(() => {
    const dialog = helpRef.current;
    if (!dialog) return;
    if (helpOpen && !dialog.open) dialog.showModal();
    if (!helpOpen && dialog.open) dialog.close();
  }, [helpOpen]);

  useEffect(() => {
    const dialog = noticeRef.current;
    if (!dialog) return;
    if (noticeOpen && !dialog.open) dialog.showModal();
    if (!noticeOpen && dialog.open) dialog.close();
  }, [noticeOpen]);

  useEffect(() => {
    const dialog = confirmRef.current;
    if (!dialog) return;
    if (asking && !dialog.open) dialog.showModal();
    if (!asking && dialog.open) dialog.close();
  }, [asking]);

  function answer(result: boolean) {
    setAsking((current) => {
      current?.resolve(result);
      return null;
    });
  }

  const value = useMemo(() => ({ toast, help, notify, confirm, page, setPage }), [toast, help, notify, confirm, page]);

  return (
    <UiContext.Provider value={value}>
      {children}

      <dialog ref={helpRef} className="dialog" onClose={() => setHelpOpen(false)} onClick={closeOnBackdrop} aria-labelledby="help-title">
        <div className="dialog-body">
          <span className="dialog-mark"><Icon name="help" size={22} /></span>
          <h2 id="help-title">{helpTitle}</h2>
          <p>{helpCopy}</p>
        </div>
        <div className="dialog-actions">
          <button className="btn btn-primary" type="button" onClick={() => setHelpOpen(false)}>Got it</button>
        </div>
      </dialog>

      <dialog ref={noticeRef} className="dialog" onClose={() => setNoticeOpen(false)} onClick={closeOnBackdrop} aria-labelledby="notify-title">
        <div className="dialog-body">
          <h2 id="notify-title">Notifications</h2>
          <EmptyState icon="bell" title="You're all caught up">
            Marketplace and order alerts will show up here when there is something to act on.
          </EmptyState>
        </div>
        <div className="dialog-actions">
          <button className="btn" type="button" onClick={() => setNoticeOpen(false)}>Close</button>
        </div>
      </dialog>

      <dialog
        ref={confirmRef}
        className="dialog"
        onClose={() => answer(false)}
        onClick={closeOnBackdrop}
        aria-labelledby="confirm-title"
        aria-describedby="confirm-copy"
      >
        {asking ? (
          <>
            <div className="dialog-body">
              <span className={asking.options.tone === 'danger' ? 'dialog-mark is-danger' : 'dialog-mark'}>
                <Icon name={asking.options.tone === 'danger' ? 'alert' : 'help'} size={22} />
              </span>
              <h2 id="confirm-title">{asking.options.title}</h2>
              <p id="confirm-copy">{asking.options.message}</p>
            </div>
            <div className="dialog-actions">
              <button className="btn" type="button" autoFocus onClick={() => answer(false)}>
                {asking.options.cancelLabel ?? 'Cancel'}
              </button>
              <button
                className={asking.options.tone === 'danger' ? 'btn btn-danger-solid' : 'btn btn-primary'}
                type="button"
                onClick={() => answer(true)}
              >
                {asking.options.confirmLabel ?? 'Confirm'}
              </button>
            </div>
          </>
        ) : null}
      </dialog>

      <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
        {toasts.map((item) => (
          <Toast key={item.id} item={item} onClose={dismiss} />
        ))}
      </div>
    </UiContext.Provider>
  );
}
