// Sign in screen: checks the username and password with the backend, then starts the session.
// The page is the public face of the workspace: a ticker and the cards that moved most on TCGplayer.
import { useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import type { AuthResponse } from '../../types/users';
import type { PublicMover } from '../../types/market';
import { ThemeToggle } from '../../components/ThemeToggle';
import { errorMessage } from '../../util/errorHelpers';
import { money } from '../../util/formatHelpers';
import { returnPath } from '../../util/returnPath';

const PLACEHOLDER_IMAGE = '/assets/tcg-icon.svg';

function moveText(change: number): string {
  const rounded = Math.round(change * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)}%`;
}

function dollarText(dollars: number): string {
  const sign = dollars > 0 ? '+' : dollars < 0 ? '−' : '';
  return `${sign}${money(Math.abs(dollars))}`;
}

function moveClass(change: number): string {
  if (change > 0) return 'gate-tick-up';
  if (change < 0) return 'gate-tick-down';
  return 'gate-tick-flat';
}

function TickerItem({ card }: { card: PublicMover }) {
  const mark = card.change > 0 ? '▲ ' : card.change < 0 ? '▼ ' : '';
  return (
    <span className="gate-tick">
      <img src={card.imageUrl || PLACEHOLDER_IMAGE} alt="" width={22} height={30} />
      <span className="gate-tick-name">{card.name}</span>
      <span className="gate-tick-price">{money(card.price)}</span>
      <span className={moveClass(card.change)}>{mark}{dollarText(card.dollars)} · {moveText(card.change)}</span>
    </span>
  );
}

export function SignIn() {
  const navigate = useNavigate();
  const location = useLocation();
  // A page that sent the user here to sign in first, e.g. a storefront where they pressed Make an offer
  const from = returnPath(location.state);
  const { login, isAuthenticated, loading } = useAuth();
  const inputUser = useRef<HTMLInputElement>(null);
  const inputPswd = useRef<HTMLInputElement>(null);

  const [showUserWarn, setUserWarn] = useState(false);
  const [showPswdWarn, setPswdWarn] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);
  const [movers, setMovers] = useState<PublicMover[]>([]);
  const [moversNote, setMoversNote] = useState('Loading TCGplayer moves…');

  const inputLength = 20;

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ movers: PublicMover[] }>('/api/market/movers')
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data.movers) ? data.movers : [];
        setMovers(list);
        setMoversNote(list.length === 0 ? 'TCGplayer moves will show here once price history is available.' : '');
      })
      .catch(() => {
        if (!cancelled) setMoversNote('TCGplayer moves are unavailable right now.');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const validateAndSignIn = async () => {
    setServerError(null);

    const username = inputUser.current?.value.trim() ?? '';
    const password = inputPswd.current?.value ?? '';

    const hasUser = username !== '';
    const hasPswd = password !== '';

    setUserWarn(!hasUser);
    setPswdWarn(!hasPswd);

    if (!hasUser || !hasPswd) {
      return;
    }

    setIsLoading(true);
    try {
      // Throws with the backend's error message (e.g. 'Invalid username or password.') if sign in fails
      const data = await apiRequest<AuthResponse>('/api/users/login', 'POST', {'Content-Type': 'application/json'}, { username, password, remember: staySignedIn });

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
  };

  if (loading) return null;
  if (isAuthenticated) return <Navigate to={from ?? '/overview'} replace />;

  const featured = movers.slice(0, 6);
  const ticker = movers.length > 0 ? [...movers, ...movers] : [];

  return (
    <div className="gate">
      <header className="gate-bar">
        <div className="brand">
          <div className="brand-mark">
            <div className="brand-logo">
              <img src="/assets/logo.png" alt="" width={18} height={16} />
            </div>
          </div>
          <div className="brand-copy">
            <p className="brand-name">DECK FLIP</p>
            <p className="brand-sub">SELLER WORKSPACE</p>
          </div>
        </div>
        <ThemeToggle />
      </header>

      <div className="gate-ticker" aria-label="Live TCGplayer prices">
        {ticker.length > 0 ? (
          <div className="gate-ticker-track">
            {ticker.map((card, index) => (
              <TickerItem key={`${card.tcgplayerId}-${index}`} card={card} />
            ))}
          </div>
        ) : (
          <p className="gate-ticker-empty">{moversNote}</p>
        )}
      </div>

      <main className="gate-main">
        <section className="gate-market">
          <p className="gate-kicker">TCGPLAYER · LAST 7 DAYS</p>
          <h1>Sell everywhere, all in one place.</h1>
          <p className="gate-lead">
            These cards moved the most money on TCGplayer in the last week. Sign in to price, list, and fulfill them from one desk.
          </p>
          {featured.length > 0 ? (
            <ul className="gate-cards">
              {featured.map((card) => (
                  <li key={card.tcgplayerId} className="gate-card">
                    <img
                      src={card.imageUrl || PLACEHOLDER_IMAGE}
                      alt=""
                      width={72}
                      height={100}
                      onError={(event) => {
                        event.currentTarget.src = PLACEHOLDER_IMAGE;
                      }}
                    />
                    <div className="gate-card-copy">
                      <p className="gate-card-name">{card.name}</p>
                      <p className="gate-card-set">{card.setName}</p>
                      <p className="gate-card-price">
                        <strong>{money(card.price)}</strong>
                        <span className={moveClass(card.change)}>{dollarText(card.dollars)}</span>
                        <span className={moveClass(card.change)}>{moveText(card.change)}</span>
                      </p>
                    </div>
                  </li>
              ))}
            </ul>
          ) : (
            <p className="gate-empty">{moversNote}</p>
          )}
        </section>

        <section className="card gate-panel">
          <p className="kpi-label">Seller workspace</p>
          <h2>Sign in</h2>
          {serverError && (
            <span className="pill pill-rose gate-error">{serverError}</span>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void validateAndSignIn();
            }}
          >
            <label className="gate-field">
              <span>Username</span>
              <input
                type="text"
                placeholder="johndoe"
                maxLength={inputLength}
                ref={inputUser}
                autoComplete="username"
              />
            </label>
            {showUserWarn && (
              <span className="pill pill-rose">Please enter your username</span>
            )}

            <label className="gate-field">
              <span>Password</span>
              <input
                type="password"
                placeholder="password123"
                maxLength={inputLength}
                ref={inputPswd}
                autoComplete="current-password"
              />
            </label>
            {showPswdWarn && (
              <span className="pill pill-rose">Please enter your password</span>
            )}

            <label className="gate-stay">
              <input
                type="checkbox"
                checked={staySignedIn}
                onChange={(event) => setStaySignedIn(event.target.checked)}
              />
              Stay signed in on this device
            </label>

            <button className="btn btn-primary gate-submit" type="submit" disabled={isLoading}>
              {isLoading ? 'Signing in…' : 'Continue'}
            </button>
          </form>
          <p className="gate-switch">
            New to Deckflip?
            <button className="btn" type="button" onClick={() => navigate('/signup', { state: location.state })}>Create account</button>
          </p>
          <p className="gate-switch">
            Just looking?
            <button className="btn" type="button" onClick={() => navigate('/sellers')}>Browse sellers</button>
          </p>
        </section>
      </main>
    </div>
  );
}
