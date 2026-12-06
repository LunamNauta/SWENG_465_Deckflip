// Logout screen: confirm, then useAuth().logout() clears the session and revokes the refresh token on the backend
import { useNavigate } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { Icon } from '../../components/Icon';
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
            <Icon name="logout" size={24} />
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
            <Icon name="info" size={17} />
            <span>Your saved profile, listings, and settings stay in your account. Sign in again to access your seller workspace.</span>
          </p>
          <div className="logout-actions">
            <button className="btn btn-lg" type="button" autoFocus onClick={() => navigate('/profile')}>Cancel</button>
            <button
              className="btn btn-primary btn-lg"
              type="button"
              onClick={() => {
                logout();
                navigate('/signin');
              }}
            >
              <Icon name="logout" size={16} />
              Confirm log out
            </button>
          </div>
          <p className="logout-hint">Cancel keeps you signed in and returns to your profile.</p>
        </section>
        <p className="logout-secure">
          <Icon name="shield" size={14} />
          Secure access for independent sellers
        </p>
      </div>
    </>
  );
}
