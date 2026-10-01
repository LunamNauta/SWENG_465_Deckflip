import { useEffect, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';

export function SignIn() {

  const { view, open } = useWorkspace();
    return (  
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', margin: '0%'}}>
            <h1 style={{marginTop: '0%'}}>
              <img className="logo" src="/assets/logo.png" width="200" alt="Deckflip Logo"/>
              <div className="kpi-row">
                <article className="card kpi">
                  <div className="kpi-label">Sell everywhere, all in one place</div>
                    <strong>Sign In</strong>
                    <div className="kpi-label">Username</div>
                    <label className="search">
                      <input
                        type="search"
                        placeholder="johndoe"
                      />
                    </label>
                    <div className="kpi-label">Password</div>
                    <label className='search'>
                      <input
                        type="search"
                        placeholder="password123"
                      />
                    </label>
                  <div>
                      <button className="btn btn-primary" type="button" aria-label="Sign In Button" onClick={() => open("overview")}>Continue</button>
                  </div>
                  <div>
                      <div className="kpi-label">New to Deckflip?</div>
                      <button className="btn btn-primary" type="button" aria-label="Create Account Button" onClick={() => open("overview")}>Create Account</button>
                  </div>
                </article>
              </div>
            </h1>
          </div>
    );
}