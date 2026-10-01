import { useEffect, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';

export function SignIn() {

  const { view, open } = useWorkspace();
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
                  <div className="kpi-label" style={{ display: 'block', textAlign: 'center', fontSize: '16px', margin: '0' }}>Sell everywhere, all in one place</div>
                    <strong style={{ display: 'block', textAlign: 'center', fontSize: '24px', margin: '10px 0', marginTop: '25px' }}>Sign In</strong>
                    <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Username</div>
                    <label className="search" style={{alignItems: 'center', marginBottom: '20px'}}>
                      <input style={{fontSize: '16px'}}
                        type="username"
                        placeholder="johndoe"
                      />
                    </label>
                    <div className="kpi-label" style={{ display: 'block', fontSize: '16px', margin: '5px' }}>Password</div>
                    <label className='search' style={{alignItems: 'center', marginBottom: '30px'}}>
                      <input style={{fontSize: '16px'}}
                        type="password"
                        placeholder="password123"
                      />
                    </label>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', margin: '10px' }}>
                      <button className="btn btn-primary" type="button" aria-label="Sign In Button"  style={{marginBottom: '20px'}} onClick={() => open("overview")}>Continue</button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
                      <div className="kpi-label" style={{ marginBottom: '15px'}}>New to Deckflip?</div>
                      <button className="btn btn-primary" type="button" aria-label="Create Account Button" onClick={() => open("overview")}>Create Account</button>
                  </div>
                </article>
              </div>
            </div>
          </div>
    );
}