// Sign up screen: validates the form, creates the account on the backend, then starts the session
import { useState } from 'react';
import type { FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import type { AuthResponse } from '../../types/users';
import { ThemeToggle } from '../../components/ThemeToggle';
import { Brand } from '../../components/Brand';
import { Icon } from '../../components/Icon';
import { Notice } from '../../components/Feedback';
import { errorMessage } from '../../util/errorHelpers';
import { returnPath } from '../../util/returnPath';

const MAX_INPUT_LEN = 20;
const MIN_PSWD_LEN = 8;
// Basic email check
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignUp() {
  const navigate = useNavigate();
  const location = useLocation();
  // A page that sent the user to sign in first, carried over from the sign-in screen
  const from = returnPath(location.state);
  const { login, isAuthenticated, loading: sessionLoading } = useAuth();

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);
  // Errors only show after the first try to submit, so the form doesn't scold while it is being filled in
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const cleanUser = username.trim();
  const cleanEmail = email.trim();
  const longEnough = password.length >= MIN_PSWD_LEN;
  const matching = password !== '' && password === confirmPassword;

  const errors = {
    username: cleanUser === '' ? 'Please enter your username' : null,
    email: cleanEmail === '' ? 'Please enter your email' : !EMAIL_REGEX.test(cleanEmail) ? 'Please enter a valid email address' : null,
    password: password === '' ? 'Please enter your password' : !longEnough ? `Passwords must be ${MIN_PSWD_LEN} to ${MAX_INPUT_LEN} characters long` : null,
    confirm: confirmPassword === '' ? 'Please confirm your password' : !matching ? 'The passwords do not match' : null,
  };
  const valid = Object.values(errors).every((error) => error === null);
  const shown = (error: string | null) => (submitted ? error : null);

  async function handleSignUp(event?: FormEvent) {
    event?.preventDefault();
    setServerError(null);
    setSubmitted(true);

    if (!valid) {
      // Put the cursor on the first field that needs fixing
      const first = errors.username ? 'signup-username' : errors.email ? 'signup-email' : errors.password ? 'signup-password' : 'signup-confirm';
      document.getElementById(first)?.focus();
      return;
    }

    setIsLoading(true);
    try {
      // Throws with the backend's error message (e.g. 'Username or email already exists.') if sign up fails
      const data = await apiRequest<AuthResponse>('/api/users', 'POST', { 'Content-Type': 'application/json' }, {
        username: cleanUser,
        email: cleanEmail,
        password,
        remember: staySignedIn,
      });

      // Save the session so RequireAuth lets the user into the app
      login(data, staySignedIn);
      navigate(from ?? '/overview');
    }
    catch (err) {
      setServerError(errorMessage(err));
    }
    finally {
      setIsLoading(false);
    }
  }

  if (sessionLoading) return null;
  if (isAuthenticated) return <Navigate to={from ?? '/overview'} replace />;

  return (
    <div className="gate gate-solo">
      <header className="gate-bar">
        <Brand />
        <ThemeToggle />
      </header>

      <main className="gate-center">
        <section className="card gate-panel">
          <p className="gate-eyebrow">Seller workspace</p>
          <h1>Create account</h1>
          {serverError ? <div className="gate-error"><Notice tone="error">{serverError}</Notice></div> : null}
          <form noValidate onSubmit={handleSignUp}>
            <div className="gate-field">
              <label htmlFor="signup-username">Username</label>
              <input
                id="signup-username"
                type="text"
                placeholder="Choose a username"
                maxLength={MAX_INPUT_LEN}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                aria-invalid={shown(errors.username) !== null}
                aria-describedby={shown(errors.username) ? 'signup-username-error' : undefined}
                onChange={(event) => setUsername(event.target.value)}
              />
              {shown(errors.username) ? <span className="field-error" id="signup-username-error" role="alert">{errors.username}</span> : null}
            </div>

            <div className="gate-field">
              <label htmlFor="signup-email">Email</label>
              <input
                id="signup-email"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                aria-invalid={shown(errors.email) !== null}
                aria-describedby={shown(errors.email) ? 'signup-email-error' : undefined}
                onChange={(event) => setEmail(event.target.value)}
              />
              {shown(errors.email) ? <span className="field-error" id="signup-email-error" role="alert">{errors.email}</span> : null}
            </div>

            <div className="gate-field">
              <label htmlFor="signup-password">Password</label>
              <div className="input-reveal">
                <input
                  id="signup-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Create a password"
                  maxLength={MAX_INPUT_LEN}
                  autoComplete="new-password"
                  value={password}
                  aria-invalid={shown(errors.password) !== null}
                  aria-describedby="signup-password-rules"
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  className="reveal"
                  type="button"
                  aria-label={showPassword ? 'Hide passwords' : 'Show passwords'}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((on) => !on)}
                >
                  <Icon name={showPassword ? 'eye-off' : 'eye'} size={18} />
                </button>
              </div>
              {shown(errors.password) ? <span className="field-error" role="alert">{errors.password}</span> : null}
              <ul className="rules" id="signup-password-rules" aria-label="Password rules">
                <li className={longEnough ? 'is-met' : ''}>
                  <Icon name={longEnough ? 'check-circle' : 'info'} size={14} />
                  {`${MIN_PSWD_LEN} to ${MAX_INPUT_LEN} characters`}
                </li>
              </ul>
            </div>

            <div className="gate-field">
              <label htmlFor="signup-confirm">Confirm password</label>
              <input
                id="signup-confirm"
                type={showPassword ? 'text' : 'password'}
                placeholder="Repeat your password"
                maxLength={MAX_INPUT_LEN}
                autoComplete="new-password"
                value={confirmPassword}
                aria-invalid={shown(errors.confirm) !== null}
                aria-describedby={shown(errors.confirm) ? 'signup-confirm-error' : undefined}
                onChange={(event) => setConfirmPassword(event.target.value)}
              />
              {shown(errors.confirm) ? <span className="field-error" id="signup-confirm-error" role="alert">{errors.confirm}</span> : null}
              {!shown(errors.confirm) && confirmPassword !== '' && matching ? (
                <span className="field-ok"><Icon name="check-circle" size={14} />Passwords match</span>
              ) : null}
            </div>

            <label className="gate-stay">
              <input
                type="checkbox"
                checked={staySignedIn}
                onChange={(event) => setStaySignedIn(event.target.checked)}
              />
              Stay signed in on this device
            </label>

            <button
              className={isLoading ? 'btn btn-primary btn-lg gate-submit is-busy' : 'btn btn-primary btn-lg gate-submit'}
              type="submit"
              aria-label="Sign Up Button"
              disabled={isLoading}
            >
              {isLoading ? 'Creating account…' : 'Sign up'}
            </button>
          </form>
          <p className="gate-switch">
            <span>Already have an account?</span>
            <button className="btn" type="button" aria-label="Sign In Button" onClick={() => navigate('/signin', { state: location.state })}>Sign in</button>
          </p>
        </section>
      </main>
    </div>
  );
}
