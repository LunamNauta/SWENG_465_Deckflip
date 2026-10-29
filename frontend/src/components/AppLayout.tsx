// Layout for every logged-in page: the sidebar, with the current route's screen next to it
import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar';

export function AppLayout() {
  return (
    <div className="app">
      <Sidebar />
      <main className="main">
        <section className="view is-active">
          <Outlet />
        </section>
      </main>
    </div>
  );
}
