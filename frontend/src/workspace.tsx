import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { restoreSession } from './api';
import { clearSession, hasSession, readRefreshToken } from './session';
import { isViewId } from './types';
import type { PricingCard, ViewId } from './types';

interface WorkspaceValue {
  view: ViewId;
  open: (id: ViewId) => void;
  pricingCard: PricingCard | null; // The card the Pricing page shows, null until one is picked
  priceCard: (card: PricingCard) => void; // Pick a card and open the Pricing page
  logout: () => void;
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

function isAuthenticated(): boolean {
  return hasSession();
}

function readPath(): ViewId {
  const path = location.pathname.replace('/', '') as ViewId;
  const validId = isViewId(path) ? path : 'signin';

  const publicViews: ViewId[] = ['signin', 'signup'];
  if (!publicViews.includes(validId) && !isAuthenticated()) {
    return 'signin';
  }

  return validId || 'signin';
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<ViewId>(readPath);
  const [toastMessage, setToastMessage] = useState<{ text: string; id: number } | null>(null);
  const [pricingCard, setPricingCard] = useState<PricingCard | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTitle, setHelpTitle] = useState('Help');
  const [helpCopy, setHelpCopy] = useState('');
  const [noticeOpen, setNoticeOpen] = useState(false);
  const inventorySearchRef = useRef<HTMLInputElement>(null);
  const helpRef = useRef<HTMLDialogElement>(null);
  const noticeRef = useRef<HTMLDialogElement>(null);

  const open = useCallback((id: ViewId) => {
    const publicViews: ViewId[] = ['signin', 'signup'];
    
    // Hard guard: If trying to access a protected view without auth, force signin
    if (!publicViews.includes(id) && !isAuthenticated()) {
      setView('signin');
      const targetPath = '/signin';
      if (location.pathname !== targetPath) {
        history.pushState(null, '', targetPath);
      }
      return;
    }

    setView(id);
    const targetPath = `/${id}`;
    if (location.pathname !== targetPath) {
      history.pushState(null, '', targetPath);
    }
    const main = document.querySelector('.main');
    if (main instanceof HTMLElement) main.scrollTop = 0;
  }, []);

  // Remember which card to price, then switch to the Pricing page
  const priceCard = useCallback((card: PricingCard) => {
    setPricingCard(card);
    open('pricing');
  }, [open]);

  const logout = useCallback(() => {
    const refreshToken = readRefreshToken()?.token;
    clearSession();
    if (refreshToken) {
      fetch('/api/users/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    open('signin');
  }, [open]);

  const toast = useCallback((message: string) => {
    setToastMessage({ text: message, id: Date.now() });
  }, []);

  const help = useCallback((title: string, copy: string) => {
    setHelpTitle(title);
    setHelpCopy(copy);
    setHelpOpen(true);
  }, []);

  const notify = useCallback(() => setNoticeOpen(true), []);

  // Listen to browser back/forward buttons (popstate)
  useEffect(() => {
    const onPopState = () => setView(readPath());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const publicViews: ViewId[] = ['signin', 'signup'];
    if (!publicViews.includes(view) && !isAuthenticated()) {
      open('signin');
    }
  }, [view, open]);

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

  useEffect(() => {
    const onExpired = () => open('signin');
    window.addEventListener('deckflip-session-expired', onExpired);
    return () => window.removeEventListener('deckflip-session-expired', onExpired);
  }, [open]);

  useEffect(() => {
    let cancelled = false;

    const verifySession = async () => {
      const publicViews: ViewId[] = ['signin', 'signup'];
      if (!hasSession() && !readRefreshToken()) return;

      const result = await restoreSession();
      if (cancelled || result === 'offline') return;

      if (result === 'signed-out') {
        if (!publicViews.includes(view)) open('signin');
        return;
      }

      if (publicViews.includes(view)) open('overview');
    };

    verifySession();
    return () => {
      cancelled = true;
    };
  }, []); // Run once on initial load

  const value = useMemo(
    () => ({ view, open, pricingCard, priceCard, logout, toast, help, notify, inventorySearchRef }),
    [view, open, pricingCard, priceCard, logout, toast, help, notify],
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
