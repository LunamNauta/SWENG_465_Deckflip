// Profile screen: the signed-in user's display name, email, profile picture and password. Every change is saved on the backend
// (api/accountApi.ts), then the saved session user is updated (auth/session.ts), so the sidebar and the rest of the app show it at once.
// The username is the sign-in name and storefront address, so it's shown but can't be changed.
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AvatarFace, clearLegacyAvatar, dataUrlToBlob, readLegacyAvatar } from '../../util/avatar';
import { PhotoAdjust } from './PhotoAdjust';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { Notice } from '../../components/Feedback';
import { Icon } from '../../components/Icon';
import { changePassword, getAccount, removeAvatar, updateProfile, uploadAvatar } from '../../api/accountApi';
import { readRefreshToken, saveSession, updateSessionUser, useSessionUser } from '../../auth/session';
import { errorMessage } from '../../util/errorHelpers';
import type { ProfileChange } from '../../types/users';

// The same limits the backend enforces (users.controller.ts), so most mistakes are caught before sending
const MAX_DISPLAY_NAME = 50;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// What is wrong with the password form, or null if it can be sent
function passwordProblem(current: string, next: string, confirm: string): string | null {
  if (current === '') return 'Enter your current password.';
  if (next.length < MIN_PASSWORD_LENGTH) return `The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (new TextEncoder().encode(next).length > MAX_PASSWORD_BYTES) return `The new password can be at most ${MAX_PASSWORD_BYTES} bytes long.`;
  if (next === current) return 'The new password must be different from the current one.';
  if (next !== confirm) return 'The new password and its confirmation don\'t match.';
  return null;
}

export function Profile() {
  const navigate = useNavigate();
  const { toast } = useUi();
  const account = useSessionUser();
  const username = account?.username ?? 'Seller';
  const savedName = account?.displayName?.trim() ?? '';
  const savedEmail = account?.email ?? '';

  const [displayName, setDisplayName] = useState(savedName);
  const [emailAddress, setEmailAddress] = useState(savedEmail);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const photoInput = useRef<HTMLInputElement>(null);
  const [adjustFile, setAdjustFile] = useState<File | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);

  const currentInput = useRef<HTMLInputElement>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Load the account as the backend has it, which picks up a change made on another device. A picture this browser kept
  // before pictures were saved on the backend is uploaded once, then forgotten here
  useEffect(() => {
    let alive = true;
    getAccount()
      .then(async (fresh) => {
        let user = fresh;
        const legacy = readLegacyAvatar(fresh.id);
        if (legacy) {
          const image = fresh.avatarUrl ? null : dataUrlToBlob(legacy);
          let handled = fresh.avatarUrl !== null; // The backend already has a picture, which wins
          if (image) {
            try {
              user = await uploadAvatar(image);
              handled = true;
            }
            catch {
              // Try again next time this screen opens
            }
          }
          if (handled) clearLegacyAvatar(fresh.id);
        }
        if (alive) updateSessionUser(user);
      })
      .catch(() => {
        // Offline, or signed out. The saved copy is still shown
      });
    return () => {
      alive = false;
    };
  }, []);

  // When the saved name or email changes (after saving, or from the load above), the form shows it
  useEffect(() => {
    setDisplayName(savedName);
    setEmailAddress(savedEmail);
  }, [savedName, savedEmail]);

  const shownName = displayName.trim() || username;
  const nameChanged = displayName.trim() !== savedName;
  const emailChanged = emailAddress.trim() !== savedEmail;
  // Save and Cancel only light up once something was changed
  const dirty = nameChanged || emailChanged;
  const hasPhoto = Boolean(account?.avatarUrl);

  function resetForm() {
    setDisplayName(savedName);
    setEmailAddress(savedEmail);
    setProfileError(null);
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    if (!dirty || savingProfile) return;

    const change: ProfileChange = {};
    if (nameChanged) {
      if (displayName.trim().length > MAX_DISPLAY_NAME) {
        setProfileError(`The display name can be at most ${MAX_DISPLAY_NAME} characters.`);
        return;
      }
      change.displayName = displayName.trim();
    }
    if (emailChanged) {
      if (!EMAIL_SHAPE.test(emailAddress.trim())) {
        setProfileError('Enter a valid email address.');
        return;
      }
      change.email = emailAddress.trim();
    }

    setSavingProfile(true);
    setProfileError(null);
    try {
      updateSessionUser(await updateProfile(change));
      toast('Profile saved.');
    }
    catch (err) {
      setProfileError(errorMessage(err));
    }
    finally {
      setSavingProfile(false);
    }
  }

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

  async function savePhoto(dataUrl: string) {
    setAdjustFile(null);
    const image = dataUrlToBlob(dataUrl);
    if (!image) {
      toast('Could not read that picture.');
      return;
    }
    setSavingPhoto(true);
    try {
      updateSessionUser(await uploadAvatar(image));
      toast('Profile photo updated.');
    }
    catch (err) {
      toast(`Could not save the photo: ${errorMessage(err)}`);
    }
    finally {
      setSavingPhoto(false);
    }
  }

  async function deletePhoto() {
    setSavingPhoto(true);
    try {
      updateSessionUser(await removeAvatar());
      toast('Profile photo removed.');
    }
    catch (err) {
      toast(`Could not remove the photo: ${errorMessage(err)}`);
    }
    finally {
      setSavingPhoto(false);
    }
  }

  async function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (changingPassword) return;

    const problem = passwordProblem(currentPassword, newPassword, confirmPassword);
    if (problem) {
      setPasswordError(problem);
      return;
    }

    setChangingPassword(true);
    setPasswordError(null);
    try {
      // Every other device is signed out by this, so the answer is a new session for this one. Keep it as long as the old one was
      const remember = readRefreshToken()?.remember ?? false;
      const session = await changePassword({ currentPassword, newPassword, remember });
      saveSession(session, remember);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast('Password changed. Your other devices were signed out.');
    }
    catch (err) {
      setPasswordError(errorMessage(err));
    }
    finally {
      setChangingPassword(false);
    }
  }

  function goToPassword() {
    currentInput.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    currentInput.current?.focus();
  }

  const passwordType = showPasswords ? 'text' : 'password';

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
            <button className="btn" type="button" disabled={savingPhoto} onClick={() => photoInput.current?.click()}>
              <Icon name="camera" size={16} />
              Change photo
            </button>
            {hasPhoto ? (
              <button className="btn" type="button" disabled={savingPhoto} onClick={() => void deletePhoto()}>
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
          onSave={(dataUrl) => void savePhoto(dataUrl)}
        />
      ) : null}
      <div className="profile-layout">
        <div className="profile-main">
          <form className="card profile-info" onSubmit={(event) => void saveProfile(event)}>
            <h2>Profile information</h2>
            <p className="profile-intro">Update the details you use in your seller workspace.</p>
            <div className="row-2">
              <label className="profile-field">Display name
                <input
                  autoComplete="nickname"
                  value={displayName}
                  maxLength={MAX_DISPLAY_NAME}
                  placeholder={username}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
                <span className="field-hint">Shown in the app instead of your username. Leave it empty to show your username.</span>
              </label>
              <label className="profile-field">Email address
                <input
                  type="email"
                  autoComplete="email"
                  value={emailAddress}
                  placeholder="Add your email address"
                  onChange={(event) => setEmailAddress(event.target.value)}
                />
                <span className="field-hint">You can also sign in with it.</span>
              </label>
            </div>
            <label className="profile-field">Username
              <input value={username} readOnly disabled />
              <span className="field-hint">Your sign-in name and storefront address. It can&apos;t be changed.</span>
            </label>
            {profileError ? <Notice tone="error">{profileError}</Notice> : null}
            <div className="profile-save">
              <p>{dirty ? 'You have unsaved changes.' : 'Changes apply after saving.'}</p>
              <div className="group">
                <button className="btn" type="button" disabled={!dirty || savingProfile} onClick={resetForm}>Cancel</button>
                <button className="btn btn-primary" type="submit" disabled={!dirty || savingProfile}>
                  {savingProfile ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          </form>

          <form className="card profile-info" onSubmit={(event) => void submitPassword(event)}>
            <h2>Password</h2>
            <p className="profile-intro">Enter your current password to choose a new one. Your other devices will be signed out.</p>
            <label className="profile-field">Current password
              <input
                ref={currentInput}
                type={passwordType}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
              />
            </label>
            <div className="row-2">
              <label className="profile-field">New password
                <input
                  type={passwordType}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                />
                <span className="field-hint">At least {MIN_PASSWORD_LENGTH} characters.</span>
              </label>
              <label className="profile-field">Confirm new password
                <input
                  type={passwordType}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </label>
            </div>
            <label className="profile-check">
              <input type="checkbox" checked={showPasswords} onChange={(event) => setShowPasswords(event.target.checked)} />
              Show passwords
            </label>
            {passwordError ? <Notice tone="error">{passwordError}</Notice> : null}
            <div className="profile-save">
              <p>You stay signed in on this device.</p>
              <div className="group">
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={changingPassword || currentPassword === '' || newPassword === ''}
                >
                  {changingPassword ? 'Changing…' : 'Change password'}
                </button>
              </div>
            </div>
          </form>
        </div>
        <div className="profile-side">
          <section className="card profile-settings">
            <h2>Account settings</h2>
            <button className="setting-row" type="button" onClick={goToPassword}>
              <span><strong>Password &amp; security</strong><span>Manage your sign-in credentials</span></span>
              <em>Change</em>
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
