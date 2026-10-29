// Logout screen: confirm, then useAuth().logout() clears the session and revokes the refresh token on the backend
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { useAuth } from '../../auth/AuthContext';
import { AvatarFace } from '../../util/avatar';
import { readSessionUser } from '../../auth/session';

export function Logout() {
  const navigate = useNavigate();
  const { logout } = useAuth();
  const account = readSessionUser();
  const name = account?.username ?? 'Seller';

  return (
    <>
      <PageHeader
        title="Log out"
        subtitle="Confirm before leaving your seller workspace."
      />
      <div className="logout-stage">
        <section className="card logout-card">
          <div className="logout-mark">
            <img src="/assets/icon-logout-lg.svg" alt="" width={24} height={24} />
          </div>
          <h2>Log out of Deck Flip?</h2>
          <p className="logout-copy">You’re about to end your session on this device. Confirming will return you to the public sign-in page.</p>
          <div className="logout-account">
            <AvatarFace userId={account?.id} name={name} className="profile-avatar sm" />
            <div>
              <strong>{name}</strong>
              <span>Pro seller</span>
            </div>
            <em>Current account</em>
          </div>
          <p className="logout-note">
            <img src="/assets/icon-info.svg" alt="" width={17} height={17} />
            <span>Your saved profile, listings, and settings stay in your account. Sign in again to access your seller workspace.</span>
          </p>
          <div className="logout-actions">
            <button className="btn" type="button" onClick={() => navigate('/profile')}>Cancel</button>
            <button
              className="btn btn-solid"
              type="button"
              onClick={() => {
                logout();
                navigate('/signin');
              }}
            >
              <img src="/assets/icon-logout-light.svg" alt="" width={16} height={16} />
              Confirm log out
            </button>
          </div>
          <p className="logout-hint">Cancel keeps you signed in and returns to your profile.</p>
        </section>
        <p className="logout-secure">
          <img src="/assets/icon-shield.svg" alt="" width={14} height={14} />
          Secure access for independent sellers
        </p>
      </div>
    </>
  );
}
