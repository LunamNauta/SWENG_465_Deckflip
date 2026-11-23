// Sign up screen: validates the form, creates the account on the backend, then starts the session
import { useState, useRef } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { useAuth } from '../../auth/AuthContext';
import type { AuthResponse } from '../../types/users';
import { ThemeToggle } from '../../components/ThemeToggle';
import { errorMessage } from '../../util/errorHelpers';
import { returnPath } from '../../util/returnPath';

export function SignUp() {  
  const navigate = useNavigate();
  const location = useLocation();
  // A page that sent the user to sign in first, carried over from the sign-in screen
  const from = returnPath(location.state);
  const { login, isAuthenticated, loading: sessionLoading } = useAuth();
  const inputUser = useRef<HTMLInputElement>(null);
  const inputEmail = useRef<HTMLInputElement>(null);
  const inputPswd = useRef<HTMLInputElement>(null);
  const inputCpswd = useRef<HTMLInputElement>(null);

  const [showUserWarn, setUserWarn] = useState(false);
  const [showEmailWarn, setEmailWarn] = useState(false);
  const [invalidEmail, setInvalidEmail] = useState(false);
  const [showPswdWarn, setPswdWarn] = useState(false);
  const [showCpswdWarn, setCpswdWarn] = useState(false);
  const [isNotMatching, setMatching] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLongEnough, setLongEnough] = useState(false);
  const [staySignedIn, setStaySignedIn] = useState(true);

  const maxInputLen = 20;
  const minPswdLen = 8;

  const checkPswdParams = () => {
    const password = inputPswd.current?.value ?? '';
    if (inputPswd.current && inputCpswd.current) {
      setMatching(inputPswd.current.value !== inputCpswd.current.value);
    };
    (password.length >= minPswdLen) ? setLongEnough(true) : setLongEnough(false);
  };

  const validateForm = () => {
    const username = inputUser.current?.value.trim() ?? '';
    const email = inputEmail.current?.value.trim() ?? '';
    const password = inputPswd.current?.value ?? '';
    const confirmPassword = inputCpswd.current?.value ?? '';

    const hasUser = username !== '';
    const hasEmail = email !== '';
    const hasPswd = password !== '';
    const hasCpswd = confirmPassword !== '';

    setUserWarn(!hasUser);
    setEmailWarn(!hasEmail);

    // Basic email regex validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const isEmailValid = hasEmail && emailRegex.test(email);
    setInvalidEmail(hasEmail && !isEmailValid);

    setPswdWarn(!hasPswd);
    setCpswdWarn(!hasCpswd);

    const passwordsMatch = password === confirmPassword;
    setMatching(!passwordsMatch);

    return hasUser && hasEmail && isEmailValid && hasPswd && hasCpswd && passwordsMatch && isLongEnough;
  };

  const handleSignUp = async () => {
    setServerError(null);

    if (!validateForm()) {
      return;
    }

    setIsLoading(true);
    try {
      // Throws with the backend's error message (e.g. 'Username or email already exists.') if sign up fails
      const data = await apiRequest<AuthResponse>('/api/users', 'POST', {'Content-Type': 'application/json'}, {
        username: inputUser.current?.value.trim(),
        email: inputEmail.current?.value.trim(),
        password: inputPswd.current?.value,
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
  };

  if (sessionLoading) return null;
  if (isAuthenticated) return <Navigate to={from ?? '/overview'} replace />;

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
              <strong style={{ display: 'block', textAlign: 'center', fontSize: '24px', margin: '10px 0', marginTop: '10px' }}>Create Account</strong>
            
              {serverError && (
                <span className={'pill pill-rose'} style={{ color: '#fb7185', display: 'block', textAlign: 'center', marginBottom: '10px' }}>
                  {serverError}
                </span>
              )}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Username</div>
              <label className="search" style={{alignItems: 'center', marginBottom: '5px'}}>
                <input style={{fontSize: '16px'}}
                  type="text"
                  placeholder="johndoe"
                  ref={inputUser}
                  maxLength={maxInputLen}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSignUp();
                      }
                    }}
                />
              </label>
              {showUserWarn && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter your username'}
                </span>}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}>Email</div>
              <label className="search" style={{alignItems: 'center', marginBottom: '5px'}}>
                <input style={{fontSize: '16px'}}
                  type="email"
                  placeholder="johndoe@email.com"
                  ref={inputEmail}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSignUp();
                      }
                    }}
                />
              </label>
              {showEmailWarn && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter your email'}
                </span>}
              {invalidEmail && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter a valid email address'}
                </span>}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}>Password</div>
              <label className='search' style={{alignItems: 'center', marginBottom: '5px'}}>
                <input style={{fontSize: '16px'}}
                  type="password"
                  placeholder="password123"
                  ref={inputPswd}
                  maxLength={maxInputLen}
                  onChange={checkPswdParams}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSignUp();
                      }
                    }}
                />
              </label>
              {showPswdWarn && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please enter your password'}
                </span>}

              <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}>Confirm Password</div>
              <label className='search' style={{alignItems: 'center', marginBottom: '5px'}}>
                <input style={{fontSize: '16px'}}
                  type="password"
                  placeholder="password123"
                  ref={inputCpswd}
                  maxLength={maxInputLen}
                  onChange={checkPswdParams}
                  onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSignUp();
                      }
                    }}
                />
              </label>
              {showCpswdWarn && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'Please confirm your password'}
                </span>}
              {!isLongEnough && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {`Passwords must be ${minPswdLen} to ${maxInputLen} characters long`}
                </span>}
              {isNotMatching && <span className={'pill pill-rose'} style={{ color: '#fb7185' }}>
                  <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                  {'The passwords do not match'}
                </span>}

              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '14px 5px 0', fontSize: '14px', color: 'var(--muted)' }}>
                <input
                  type="checkbox"
                  checked={staySignedIn}
                  onChange={(event) => setStaySignedIn(event.target.checked)}
                />
                Stay signed in on this device
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '10px', marginTop: '15px' }}>
                <button 
                  className="btn btn-primary" 
                  type="button" 
                  aria-label="Sign Up Button"  
                  style={{marginBottom: '5px'}} 
                  disabled={isLoading}
                  onClick={handleSignUp}
                >
                  {isLoading ? 'Creating Account...' : 'Sign Up'}
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
                <div className="kpi-label" style={{ marginBottom: '15px'}}>Already have an account?</div>
                <button className="btn btn-primary" type="button" aria-label="Sign In Button" onClick={() => navigate('/signin', { state: location.state })}>Sign In</button>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}
