import { useWorkspace } from '../workspace';
import { useState } from 'react';
import { useRef } from 'react';

export function SignIn() {

  const { open } = useWorkspace();
  const inputUser = useRef<HTMLInputElement>(null);
  const inputPswd = useRef<HTMLInputElement>(null);
  const [showUserWarn, setUserWarn] = useState(false);
  const [showPswdWarn, setPswdWarn] = useState(false);

  function isEmpty() {
    if (inputUser.current.value === '' || inputPswd.current.value === '') {
      (inputUser.current.value === '') ? setUserWarn(true) : setUserWarn(false);
      (inputPswd.current.value === '') ? setPswdWarn(true) : setPswdWarn(false);
      console.log('is empty');
      return true;
    }
    console.log('full');
    return false;
  }
  
  return (  
    <div style={{
      display: 'flex', 
      flexDirection: 'column',           alignItems: 'center',       /* Centers everything horizontally */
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
            <div className="kpi-label" style={{ display: 'block', textAlign: 'center', fontSize: '16px', margin: '0' }}>Sell everywhere, all in one place</div>
            <strong style={{ display: 'block', textAlign: 'center', fontSize: '24px', margin: '10px 0', marginTop: '25px' }}>Sign In</strong>
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Username</div>
            <label className="search" style={{alignItems: 'center', marginBottom: '10px'}}>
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
            <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px', marginTop: '10px' }}>Password</div>
            <label className='search' style={{alignItems: 'center', marginBottom: '10px'}}>
              <input style={{fontSize: '16px'}}
                type="password"
                placeholder="password123"
                ref={inputPswd}
              />
            </label>
            {showPswdWarn && <span className={'pill pill-rose'}  style={{ color: '#fb7185' }}>
                <img src={'/assets/dot-rose.svg'} alt="" width={6} height={6} />
                {'Please enter your password'}
              </span>}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '10px', marginTop: '20px' }}>  
              <button className="btn btn-primary" type="button" aria-label="Sign In Button"  style={{marginBottom: '20px'}} onClick={() => (isEmpty() ? null : open("overview"))}>Continue</button>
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