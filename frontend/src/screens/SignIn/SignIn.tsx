// Sign in screen: checks the username and password with the backend, then starts the session
import { useState, useRef } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import type { AuthResponse } from '../../types/users';
import { ThemeToggle } from '../../components/ThemeToggle';
import { errorMessage } from '../../util/errorHelpers';

export function SignIn() {
  const navigate = useNavigate();
  const { login, isAuthenticated, loading } = useAuth();
  const inputUser = useRef<HTMLInputElement>(null);
  const inputPswd = useRef<HTMLInputElement>(null);
  
  const [showUserWarn, setUserWarn] = useState(false);
  const [showPswdWarn, setPswdWarn] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);

 const inputLength = 20;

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
      navigate('/overview');
    }
    catch (err) {
      setServerError(errorMessage(err));
    }
    finally {
      setIsLoading(false);
    }
  };

  if (loading) return null;
  if (isAuthenticated) return <Navigate to="/overview" replace />;

  return (
    <div className="app">
      <div className="auth-screen" style={{
        display: 'flex', 
        flexDirection: 'column',         
        alignItems: 'center',       
        justifyContent: 'center',   
        height: '100vh', 
        width: '100vw',
        backgroundColor: 'var(--bg)', 
        boxSizing: 'border-box'
      }}>
        <ThemeToggle />
        <div style={{ 
          display: 'flex', 
          flexDirection: 'column',
          alignItems: 'center',
          width: '100%',
          maxWidth: '30vw',         
          zIndex: 1
        }}>
        <img className="logo" src="/assets/logo.png" width="200" alt="Deckflip Logo" style={{ display: 'block', margin: '0 auto 20px auto' }}/>
          <div className="kpi-row"  style={{ width: '100%', display: 'block', position: 'static', margin: '0' }}>
            <article className="card kpi"  style={{ width: '100%', display: 'block', position: 'static', margin: '0 auto 20px' }}>
              <div className="kpi-label" style={{ display: 'block', textAlign: 'center', fontSize: '16px', margin: '0' }}>Sell everywhere, all in one place</div>
              <strong style={{ display: 'block', textAlign: 'center', fontSize: '24px', margin: '10px 0', marginTop: '25px' }}>Sign In</strong>
            
              {serverError && (
                <span className={'pill pill-rose'} style={{ color: '#fb7185', display: 'block', textAlign: 'center', marginBottom: '10px' }}>
                  {serverError}
                </span>
              )}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Username</div>
              <label className="search" style={{alignItems: 'center', marginBottom: '10px'}}>
                <input style={{fontSize: '16px'}}
                  type="text"
                  placeholder="johndoe"
                  maxLength={inputLength}
                  ref={inputUser}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        validateAndSignIn();
                      }
                    }}
                />
              </label>
              {showUserWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter your username'}
                </span>}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop: '10px' }}>Password</div>
              <label className='search' style={{alignItems: 'center', marginBottom: '10px'}}>
                <input style={{fontSize: '16px'}}
                  type="password"
                  placeholder="password123"
                  maxLength={inputLength}
                  ref={inputPswd}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        validateAndSignIn();
                      }
                    }}
                />
              </label>
              {showPswdWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter your password'}
                </span>}

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '14px 5px 0', fontSize: '14px', color: 'var(--muted)' }}>
                <input
                  type="checkbox"
                  checked={staySignedIn}
                  onChange={(event) => setStaySignedIn(event.target.checked)}
                />
                Stay signed in on this device
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '10px', marginTop: '20px' }}>  
                <button 
                  className="btn btn-primary" 
                  type="button" 
                  aria-label="Sign In Button"  
                  style={{marginBottom: '20px'}} 
                  disabled={isLoading}
                  onClick={validateAndSignIn}
                >
                  {isLoading ? 'Signing In...' : 'Continue'}
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
                <div className="kpi-label" style={{ marginBottom: '15px'}}>New to Deckflip?</div>
                <button className="btn btn-primary" type="button" aria-label="Create Account Button" onClick={() => navigate('/signup')}>Create Account</button>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}
