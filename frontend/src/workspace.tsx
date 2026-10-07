import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { isViewId } from './types';
import type { PricingCard, ViewId } from './types';

interface WorkspaceValue {
  view: ViewId;
  open: (id: ViewId) => void;
  pricingCard: PricingCard | null; // The card the Pricing page shows, null until one is picked
  priceCard: (card: PricingCard) => void; // Pick a card and open the Pricing page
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
  const token = localStorage.getItem('authToken');
  const user = localStorage.getItem('user');
  
  const hasValidToken = token && token !== 'null' && token !== 'undefined';
  const hasValidUser = user && user !== 'null' && user !== 'undefined';

  return Boolean(hasValidToken && hasValidUser);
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
    const verifySession = async () => {
      const token = localStorage.getItem('authToken');
      const publicViews: ViewId[] = ['signin', 'signup'];
      
      // Don't bother verifying if they are already on a public page and have no token
      if (!token && publicViews.includes(view)) return;

      try {
        const response = await fetch('/api/users/verify', {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        if (!response.ok) {
          // The backend rejected the token. Wipe everything and force sign-in.
          localStorage.removeItem('authToken');
          localStorage.removeItem('user');
          open('signin');
        }
      } catch (err) {
        console.error('Session verification failed', err);
      }
    };

    verifySession();
  }, []); // Run once on initial load

  const value = useMemo(
    () => ({ view, open, pricingCard, priceCard, toast, help, notify, inventorySearchRef }),
    [view, open, pricingCard, priceCard, toast, help, notify],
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
