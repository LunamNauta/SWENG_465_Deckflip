// Profile screen: the signed-in user's details and profile photo. The photo is only saved in this browser (util/avatar.tsx)
import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { AvatarFace, clearAvatar, saveAvatar, useAvatar } from '../../util/avatar';
import { PhotoAdjust } from './PhotoAdjust';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { Icon } from '../../components/Icon';
import { readSessionUser, splitName } from '../../auth/session';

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
  const photoInput = useRef<HTMLInputElement>(null);
  const photo = useAvatar(account?.id);
  const [adjustFile, setAdjustFile] = useState<File | null>(null);

  function resetForm() {
    setFirstName(parts.first);
    setLastName(parts.last);
    setEmailAddress(email);
    setDisplayName(name);
    setAbout('');
  }

  const shownName = displayName.trim() || name;
  // Save and Cancel only light up once something was changed
  const dirty = firstName !== parts.first || lastName !== parts.last || emailAddress !== email || displayName !== name || about !== '';

  function onPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || account?.id == null) return;
    if (!file.type.startsWith('image/')) {
      toast('Choose an image file.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast('Choose an image smaller than 8 MB.');
      return;
    }
    setAdjustFile(file);
  }

  return (
    <>
      <PageHeader
        title="Profile & account"
        subtitle="Manage your seller profile, workspace preferences, and account."
      />
      <section className="card profile-preview">
        <div className="profile-identity">
          <AvatarFace userId={account?.id} name={shownName} className="profile-avatar" />
          <div className="profile-seller">
            <div className="profile-name-row">
              <h2>{shownName}</h2>
              <span className="profile-plan">Pro seller</span>
            </div>
            <p>Your seller identity across the Deck Flip workspace.</p>
          </div>
          <div className="profile-photo-actions">
            <button className="btn" type="button" onClick={() => photoInput.current?.click()}>
              <Icon name="camera" size={16} />
              Change photo
            </button>
            {photo ? (
              <button
                className="btn"
                type="button"
                onClick={() => {
                  if (account?.id == null) return;
                  clearAvatar(account.id);
                  toast('Profile photo removed.');
                }}
              >
                Remove photo
              </button>
            ) : null}
          </div>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            hidden
            onChange={onPhoto}
          />
        </div>
      </section>
      {adjustFile && account?.id != null ? (
        <PhotoAdjust
          file={adjustFile}
          onCancel={() => setAdjustFile(null)}
          onSave={(dataUrl) => {
            saveAvatar(account.id, dataUrl);
            setAdjustFile(null);
            toast('Profile photo updated.');
          }}
        />
      ) : null}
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
              <input autoComplete="given-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} />
            </label>
            <label className="profile-field">Last name
              <input autoComplete="family-name" value={lastName} onChange={(event) => setLastName(event.target.value)} />
            </label>
          </div>
          <div className="row-2">
            <label className="profile-field">Email address
              <input
                type="email"
                autoComplete="email"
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
            <p>{dirty ? 'You have unsaved changes.' : 'Changes apply after saving.'}</p>
            <div className="group">
              <button className="btn" type="button" disabled={!dirty} onClick={resetForm}>Cancel</button>
              <button className="btn btn-primary" type="submit" disabled={!dirty}>Save changes</button>
            </div>
          </div>
        </form>
        <div className="profile-side">
          <section className="card profile-settings">
            <h2>Account settings</h2>
            <button className="setting-row" type="button" onClick={() => toast('Password changes are not available yet.')}>
              <span><strong>Password &amp; security</strong><span>Manage your sign-in credentials</span></span>
              <em>Manage</em>
              <Icon name="chevron-right" size={14} />
            </button>
            <button className="setting-row" type="button" onClick={() => toast('Notification settings are not available yet.')}>
              <span><strong>Notifications</strong><span>Choose your workspace alerts</span></span>
              <em>Edit</em>
              <Icon name="chevron-right" size={14} />
            </button>
            <button className="setting-row" type="button" onClick={() => toast('You are on the Pro seller plan.')}>
              <span><strong>Seller plan</strong><span>Pro seller</span></span>
              <em>View plan</em>
              <Icon name="chevron-right" size={14} />
            </button>
          </section>
          <section className="card profile-support">
            <h2><Icon name="help" size={18} />Seller support</h2>
            <p>Find answers about your account, listings, and connected marketplaces.</p>
            <div className="support-links">
              <button type="button" onClick={() => toast('Help center is not connected yet.')}>Help center<Icon name="external" size={12} /></button>
              <button type="button" onClick={() => toast('Contact support is not connected yet.')}>Contact support<Icon name="external" size={12} /></button>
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
          <Icon name="logout" size={16} />
          Log out
        </button>
      </section>
    </>
  );
}
