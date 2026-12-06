// Layout for every logged-in page: sidebar (desktop / tablet), top bar and tab bar (phone), and the current route's screen
import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { TabBar } from './TabBar';

export function AppLayout() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // A new page starts at the top, and keyboard / screen reader focus moves to it
  useEffect(() => {
    window.scrollTo(0, 0);
    mainRef.current?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="app">
      <a className="skip-link" href="#main">Skip to content</a>
      <Sidebar />
      <div className="column">
        <TopBar />
        <main className="main" id="main" tabIndex={-1} ref={mainRef}>
          {/* Keyed by the path, so every page change replays the fade-in */}
          <section className="view" key={pathname}>
            <Outlet />
          </section>
        </main>
      </div>
      <TabBar />
    </div>
  );
}
