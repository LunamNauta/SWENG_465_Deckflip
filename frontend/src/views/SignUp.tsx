import { useWorkspace } from '../workspace'
import { useState } from 'react';
import { useRef } from 'react';

export function SignUp() { 
    
  const { open } = useWorkspace();
  const inputUser = useRef<HTMLInputElement>(null);
  const inputEmail = useRef<HTMLInputElement>(null);
  const inputPswd = useRef<HTMLInputElement>(null);
  const inputCpswd = useRef<HTMLInputElement>(null);
  const [showUserWarn, setUserWarn] = useState(false);
  const [showEmailWarn, setEmailWarn] = useState(false);
  const [showPswdWarn, setPswdWarn] = useState(false);
  const [showCpswdWarn, setCpswdWarn] = useState(false);
  const [isNotMatching, setMatching] = useState(false);

  const checkMatching = () => {
    if (inputPswd.current.value === inputCpswd.current.value) {
      setMatching(false);
    }
    else {
      setMatching(true);
    }
  }

  function isEmpty() {
    if (inputUser.current.value === '' || inputPswd.current.value === '') {
      (inputUser.current.value === '') ? setUserWarn(true) : setUserWarn(false);
      (inputEmail.current.value === '') ? setEmailWarn(true) : setEmailWarn(false);
      (inputPswd.current.value === '') ? setPswdWarn(true) : setPswdWarn(false);
      (inputCpswd.current.value === '') ? setCpswdWarn(true) : setCpswdWarn(false);
      return true;
    }
    return false;
  }

  return (  
    <div style={{
      display: 'flex', 
      flexDirection: 'column', 
      alignItems: 'center',       /* Centers everything horizontally */
      justifyContent: 'center',   /* Centers everything vertically */
      height: '100vh', 
      width: '100vw',
      backgroundColor: '#0b0f19',  /* Standardized dark background */
      boxSizing: 'border-box'
    }}>
      <div style={{ 
        display: 'flex', 
        flexDirection: 'column', 
        alignItems: 'center',
        width: '100%',
        maxWidth: '30vw',        /* Keeps the layout clean and compact */
        zIndex: 1
      }}>
        <img className="logo" src="/assets/logo.png" width="200" alt="Deckflip Logo" style={{ display: 'block', margin: '0 auto 20px auto' }}/>
        <div className="kpi-row"  style={{ width: '100%', display: 'block', position: 'static', margin: '0' }}>
          <article className="card kpi"  style={{ width: '100%', display: 'block', position: 'static', margin: '0 auto 20px' }}>
            <strong style={{ display: 'block', textAlign: 'center', fontSize: '24px', margin: '10px 0', marginTop: '10px' }}>Create Account</strong>
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Username</div>
            <label className="search" style={{alignItems: 'center', marginBottom: '5px'}}>
              <input style={{fontSize: '16px'}}
                type="username"
                placeholder="johndoe"
                ref={inputUser}
              />
            </label>
            {showUserWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please enter your username'}
              </span>}
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}>Email</div>
            <label className="search" style={{alignItems: 'center', marginBottom: '5px'}}>
              <input style={{fontSize: '16px'}}
                type="email"
                placeholder="johndoe@email.com"
                ref={inputEmail}
              />
            </label>
            {showEmailWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please enter your email'}
              </span>}
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}>Password</div>
            <label className='search' style={{alignItems: 'center', marginBottom: '5px'}}>
              <input style={{fontSize: '16px'}}
                type="password"
                placeholder="password123"
                ref={inputPswd}
                onChange={checkMatching}
              />
            </label>
            {showPswdWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please enter your password'}
              </span>}
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop:'15px' }}> Confirm Password</div>
            <label className='search' style={{alignItems: 'center', marginBottom: '5px'}}>
              <input style={{fontSize: '16px'}}
                type="password"
                placeholder="password123"
                ref={inputCpswd}
                onChange={checkMatching}
              />
            </label>
            {showCpswdWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please confirm your password'}
              </span>}
            {isNotMatching && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'The passwords do not match'}
              </span>}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '10px', marginTop: '15px' }}>
              <button className="btn btn-primary" type="button" aria-label="Sign In Button"  style={{marginBottom: '5px'}} onClick={() => ((isEmpty() || isNotMatching)? null : open("overview"))}>Sign Up</button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
              <div className="kpi-label" style={{ marginBottom: '15px'}}>Already have an account?</div>
              <button className="btn btn-primary" type="button" aria-label="Create Account Button" onClick={() => open('signin')}>Sign In</button>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}