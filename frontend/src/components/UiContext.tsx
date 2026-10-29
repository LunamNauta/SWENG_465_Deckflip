// App-wide UI: the toast, the help dialog and the notifications dialog. Screens open them with useUi()
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

interface UiValue {
  toast: (message: string) => void;
  help: (title: string, copy: string) => void;
  notify: () => void;
}

const UiContext = createContext<UiValue | null>(null);

export function useUi(): UiValue {
  const value = useContext(UiContext);
  if (!value) throw new Error('useUi must be used inside UiProvider');
  return value;
}

// Sits above the routes, so a toast stays up when the page changes
export function UiProvider({ children }: { children: ReactNode }) {
  const [toastMessage, setToastMessage] = useState<{ text: string; id: number } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTitle, setHelpTitle] = useState('Help');
  const [helpCopy, setHelpCopy] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const helpRef = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLDialogElement>(null);

  const toast = useCallback((message: string) => {
    setToastMessage({ text: message, id: Date.now() });
  }, []);

  const help = useCallback((title: string, copy: string) => {
    setHelpTitle(title);
    setHelpCopy(copy);
    setHelpOpen(true);
  }, []);

  const notify = useCallback(() => setNoticeOpen(true), []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => setToastMessage(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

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

  const value = useMemo(() => ({ toast, help, notify }), [toast, help, notify]);

  return (
    <UiContext.Provider value={value}>
      {children}
      <dialog ref={helpRef} onClose={() => setHelpOpen(false)}>
        <h2>{helpTitle}</h2>
        <p>{helpCopy}</p>
        <button className="btn" type="button" onClick={() => setHelpOpen(false)}>Close</button>
      </dialog>
      <dialog ref={noticeRef} onClose={() => setNoticeOpen(false)}>
        <h2>Notifications</h2>
        <p>4 orders are waiting in the feed. Depop still needs a connection retry.</p>
        <button className="btn" type="button" onClick={() => setNoticeOpen(false)}>Close</button>
      </dialog>
      {toastMessage ? <p className="toast">{toastMessage.text}</p> : null}
    </UiContext.Provider>
  );
}
