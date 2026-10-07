import type { ReactNode } from 'react';
import { useWorkspace, WorkspaceProvider } from './workspace';
import { Sidebar } from './components/Sidebar';
import { SignIn } from './views/SignIn';
import { SignUp } from './views/SignUp';
import { Overview } from './views/Overview';
// Integrations is hidden for now (may be removed later). Uncomment to bring it back
// import { Integrations } from './views/Integrations';
import { Analytics } from './views/Analytics';
import { Inventory } from './views/Inventory';
import { Drafts } from './views/Drafts';
import { Scanner } from './views/Scanner';
import { Editor } from './views/Editor';
import { Pricing } from './views/Pricing';
import { Publisher } from './views/Publisher';
import { Fulfillment } from './views/Fulfillment';
import type { ViewId } from './types';

function View({ id, children }: { id: ViewId; children: ReactNode }) {
  const { view } = useWorkspace();
  
  return (
    <section className={view === id ? 'view is-active' : 'view'} id={id}>
      {children}
    </section>
  );
}

// Helper to check authentication status
function isAuthenticated(): boolean {
  const token = localStorage.getItem('authToken');
  const user = localStorage.getItem('user');
  
  const hasValidToken = token && token !== 'null' && token !== 'undefined';
  const hasValidUser = user && user !== 'null' && user !== 'undefined';

  // Changed from || to &&
  return Boolean(hasValidToken && hasValidUser); 
}

function Shell() {
  const { view } = useWorkspace();
  
  const publicViews: ViewId[] = ['signin', 'signup'];

  // If the user is trying to view a protected page and is NOT authenticated, force signin
  if (!publicViews.includes(view) && !isAuthenticated()) {
    return (
      <div className="app">
        <SignIn />
      </div>
    );
  }

  if (view === 'signin') {
    return (
      <div className="app">
        <SignIn />
      </div>
    );
  }
  else if (view === 'signup') {
    return (
      <div className="app">
        <SignUp />
      </div>
    );
  }
  else {
    return (
      <div className="app">
        <Sidebar />
        <main className="main">
          <View id="overview"><Overview /></View>
          {/* <View id="integrations"><Integrations /></View> */}
          <View id="analytics"><Analytics /></View>
          <View id="inventory"><Inventory /></View>
          <View id="drafts"><Drafts /></View>
          <View id="scanner"><Scanner /></View>
          <View id="editor"><Editor /></View>
          <View id="pricing"><Pricing /></View>
          <View id="publisher"><Publisher /></View>
          <View id="fulfillment"><Fulfillment /></View>
        </main>
      </div>
    );
  } 
}

export function App() {
  return (
    <WorkspaceProvider>
      <Shell />
    </WorkspaceProvider>
  );
}
