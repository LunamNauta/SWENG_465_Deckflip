import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { isViewId } from './types';
import type { ViewId } from './types';

interface WorkspaceValue {
  view: ViewId;
  open: (id: ViewId) => void;
  toast: (message: string) => void;
  help: (title: string, copy: string) => void;
  notify: () => void;
  inventorySearchRef: RefObject<HTMLInputElement | null>;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

function readHash(): ViewId {
  const id = location.hash.replace('#', '');
  return isViewId(id) ? id : 'overview';
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<ViewId>(readHash);
  const [toastMessage, setToastMessage] = useState<{ text: string; id: number } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTitle, setHelpTitle] = useState('Help');
  const [helpCopy, setHelpCopy] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const inventorySearchRef = useRef<HTMLInputElement>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLDialogElement>(null);

  const open = useCallback((id: ViewId) => {
    setView(id);
    if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
    const main = document.querySelector('.main');
    if (main instanceof HTMLElement) main.scrollTop = 0;
  }, []);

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
    const onHash = () => setView(readHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        open('inventory');
        inventorySearchRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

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

  const value = useMemo(
    () => ({ view, open, toast, help, notify, inventorySearchRef }),
    [view, open, toast, help, notify],
  );

  return (
    <WorkspaceContext.Provider value={value}>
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
    </WorkspaceContext.Provider>
  );
}
