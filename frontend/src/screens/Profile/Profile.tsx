import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { useUi } from '../../GlobalComponents/UiContext';
import { initials, readSessionUser, splitName } from '../../session';

export function Profile() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const account = readSessionUser();
  const name = account?.username ?? 'Seller';
  const email = account?.email ?? '';
  const parts = splitName(name);
  const [firstName, setFirstName] = useState(parts.first);
  const [lastName, setLastName] = useState(parts.last);
  const [emailAddress, setEmailAddress] = useState(email);
  const [displayName, setDisplayName] = useState(name);
  const [about, setAbout] = useState('');

  function resetForm() {
    setFirstName(parts.first);
    setLastName(parts.last);
    setEmailAddress(email);
    setDisplayName(name);
    setAbout('');
  }

  const shownName = displayName.trim() || name;

  return (
    <>
      <PageHeader
        title="Profile & account"
        subtitle="Manage your seller profile, workspace preferences, and account."
      />
      <section className="card profile-preview">
        <div className="profile-cover">
          <img className="profile-cover-art" src="/assets/profile-cover.svg" alt="" />
          <div>
            <p>PROFILE BACKGROUND</p>
            <strong>Deck Flip · Default</strong>
          </div>
          <div className="profile-cover-actions">
            <button className="btn" type="button" onClick={() => toast('Background stays on the Deck Flip default.')}>
              <img src="/assets/icon-image.svg" alt="" width={16} height={16} />
              Change background
            </button>
            <button className="btn" type="button" onClick={() => toast('The default background stays in place.')}>Remove</button>
          </div>
        </div>
        <div className="profile-identity">
          <div className="profile-avatar" aria-hidden="true">{initials(shownName)}</div>
          <div className="profile-seller">
            <div className="profile-name-row">
              <h2>{shownName}</h2>
              <span className="profile-plan">Pro seller</span>
            </div>
            <p>Your seller identity across the Deck Flip workspace.</p>
          </div>
          <button className="btn" type="button" onClick={() => toast('Photo changes are not saved yet.')}>
            <img src="/assets/icon-camera-sm.svg" alt="" width={16} height={16} />
            Change photo
          </button>
        </div>
      </section>
      <div className="profile-layout">
        <form
          className="card profile-info"
          onSubmit={(event) => {
            event.preventDefault();
            toast('Profile details stay tied to your account.');
          }}
        >
          <h2>Profile information</h2>
          <p className="profile-intro">Update the details you use in your seller workspace.</p>
          <div className="row-2">
            <label className="profile-field">First name
              <input value={firstName} onChange={(event) => setFirstName(event.target.value)} />
            </label>
            <label className="profile-field">Last name
              <input value={lastName} onChange={(event) => setLastName(event.target.value)} />
            </label>
          </div>
          <div className="row-2">
            <label className="profile-field">Email address
              <input
                type="email"
                value={emailAddress}
                placeholder="Add your email address"
                onChange={(event) => setEmailAddress(event.target.value)}
              />
            </label>
            <label className="profile-field">Seller display name
              <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} />
            </label>
          </div>
          <label className="profile-field">About you
            <textarea
              value={about}
              placeholder="Write a short introduction for your seller profile…"
              onChange={(event) => setAbout(event.target.value)}
            />
          </label>
          <div className="profile-save">
            <p>Changes apply after saving.</p>
            <div className="group">
              <button className="btn" type="button" onClick={resetForm}>Cancel</button>
              <button className="btn btn-solid" type="submit">Save changes</button>
            </div>
          </div>
        </form>
        <div className="profile-side">
          <section className="card profile-settings">
            <h2>Account settings</h2>
            <button className="setting-row" type="button" onClick={() => toast('Password changes are not available yet.')}>
              <span><strong>Password &amp; security</strong><span>Manage your sign-in credentials</span></span>
              <em>Manage</em>
              <img src="/assets/chevron-right.svg" alt="" width={14} height={14} />
            </button>
            <button className="setting-row" type="button" onClick={() => toast('Notification settings are not available yet.')}>
              <span><strong>Notifications</strong><span>Choose your workspace alerts</span></span>
              <em>Edit</em>
              <img src="/assets/chevron-right.svg" alt="" width={14} height={14} />
            </button>
            <button className="setting-row" type="button" onClick={() => toast('You are on the Pro seller plan.')}>
              <span><strong>Seller plan</strong><span>Pro seller</span></span>
              <em>View plan</em>
              <img src="/assets/chevron-right.svg" alt="" width={14} height={14} />
            </button>
          </section>
          <section className="card profile-support">
            <h2><img src="/assets/icon-help-circle.svg" alt="" width={18} height={18} />Seller support</h2>
            <p>Find answers about your account, listings, and connected marketplaces.</p>
            <div className="support-links">
              <button type="button" onClick={() => toast('Help center is not connected yet.')}>Help center ↗</button>
              <button type="button" onClick={() => toast('Contact support is not connected yet.')}>Contact support ↗</button>
            </div>
          </section>
        </div>
      </div>
      <section className="card profile-session">
        <div>
          <h2>Log out of Deck Flip</h2>
          <p>End your session on this device. You’ll confirm before leaving the workspace.</p>
        </div>
        <button className="btn logout-btn" type="button" onClick={() => navigate('/logout')}>
          <img src="/assets/icon-logout.svg" alt="" width={16} height={16} />
          Log out
        </button>
      </section>
    </>
  );
}
