import { useState, useRef } from 'react';
import { saveSession } from '../session';
import { useWorkspace } from '../workspace';

export function SignIn() {
  const { open } = useWorkspace();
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
      const response = await fetch('/api/users/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, remember: staySignedIn }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Invalid credentials.');
      }

      // Success: Navigate to overview using your workspace open function
      const data = await response.json();

      saveSession(data, staySignedIn);

      open('overview');
    }
    catch (err) {
      setServerError((err as Error).message);
    }
    finally {
      setIsLoading(false);
    }
  };

  return (  
    <div style={{
      display: 'flex', 
      flexDirection: 'column',         
      alignItems: 'center',       
      justifyContent: 'center',   
      height: '100vh', 
      width: '100vw',
      backgroundColor: '#0b0f19', 
      boxSizing: 'border-box'
    }}>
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
              />
            </label>
            {showPswdWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please enter your password'}
              </span>}

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', margin: '14px 5px 0', fontSize: '14px', color: '#94a3b8' }}>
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
              <button className="btn btn-primary" type="button" aria-label="Create Account Button" onClick={() => open('signup')}>Create Account</button>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
