// Root component of the frontend: the app-wide providers and every route in one flat list
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider } from './auth/AuthContext';
import { RequireAuth } from './auth/RequireAuth';
import { UiProvider } from './components/UiContext';
import { AppLayout } from './components/AppLayout';
import { PublicLayout } from './components/PublicLayout';
import { SignIn } from './screens/SignIn/SignIn';
import { SignUp } from './screens/SignUp/SignUp';
import { Sellers } from './screens/Sellers/Sellers';
import { Storefront } from './screens/Storefront/Storefront';
import { Offers } from './screens/Offers/Offers';
import { Overview } from './screens/Overview/Overview';
import { Integrations } from './screens/Integrations/Integrations';
import { Analytics } from './screens/Analytics/Analytics';
import { Inventory } from './screens/Inventory/Inventory';
import { Search } from './screens/Search/Search';
import { Collector } from './screens/Collector/Collector';
import { InventoryCard } from './screens/Inventory/InventoryCard';
import { Scanner } from './screens/Scanner/Scanner';
import { Editor } from './screens/Editor/Editor';
import { Pricing } from './screens/Pricing/Pricing';
import { Publisher } from './screens/Publisher/Publisher';
import { Fulfillment } from './screens/Fulfillment/Fulfillment';
import { Profile } from './screens/Profile/Profile';
import { Logout } from './screens/Logout/Logout';

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <UiProvider>
          {/* prettier-ignore */}
          <Routes>
            <Route path="/signin" element={<SignIn />} />
            <Route path="/signup" element={<SignUp />} />

            {/* Public pages: anyone can open them, signed in or not. PublicLayout adds a brand bar instead of the sidebar */}
            <Route element={<PublicLayout />}>
              <Route path="/sellers" element={<Sellers />} />
              <Route path="/u/:username" element={<Storefront />} />
            </Route>

            {/* Logged-in pages: RequireAuth checks the session, AppLayout adds the sidebar */}
            <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
              <Route path="/overview" element={<Overview />} />
              <Route path="/integrations" element={<Integrations />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/inventory" element={<Inventory />} />
              <Route path="/collector" element={<Collector />} />
              <Route path="/search" element={<Search />} />
              <Route path="/offers" element={<Offers />} />
              <Route path="/inventory/:draftId" element={<InventoryCard />} />
              {/* Drafts used to be its own page. They live in the inventory now, so old links and bookmarks land there */}
              <Route path="/drafts" element={<Navigate to="/inventory" replace />} />
              <Route path="/scanner" element={<Scanner />} />
              <Route path="/editor" element={<Editor />} />
              <Route path="/pricing" element={<Pricing />} />
              <Route path="/publisher" element={<Publisher />} />
              <Route path="/fulfillment" element={<Fulfillment />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="/logout" element={<Logout />} />
            </Route>

            {/* Unknown paths (including /) go to sign in */}
            <Route path="*" element={<Navigate to="/signin" replace />} />
          </Routes>
        </UiProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
