import { useEffect, useState } from 'react';
import { PageHeader } from '../components/PageHeader';
import { useWorkspace } from '../workspace';

export function Scanner() {
  const { open, toast } = useWorkspace();
  const [captured, setCaptured] = useState(false);

  useEffect(() => {
    if (!captured) return;
    const timer = window.setTimeout(() => open('editor'), 700);
    return () => window.clearTimeout(timer);
  }, [captured, open]);

  return (
    <>
      <PageHeader
        title="Card scanner & upload"
        subtitle="Capture a card to identify its set, printing, condition, and current market value."
      />
      <div className="workspace">
        <section className="card capture">
          <div className="capture-head">
            <div className="live"><img src="/assets/live.svg" alt="" width={9} height={9} />CAMERA LIVE</div>
            <span className="pill pill-green"><img src="/assets/dot-green.svg" alt="" width={6} height={6} />Auto-recognition on</span>
          </div>
          <div className="camera">
            <img className="camera-photo" src="/assets/camera-preview.png" alt="Live camera preview of a card on a wood surface" />
            <div className="guide" aria-hidden="true" />
            <div className="progress-card">
              <div className="progress-label">
                <span>Recognizing card…</span>
                <b>{captured ? '3.0s / 3s' : '2.1s / 3s'}</b>
              </div>
              <div className="track"><span style={captured ? { width: '100%' } : undefined} /></div>
            </div>
          </div>
          <div className="capture-foot">
            <span>Align all four corners · Avoid glare · Hold steady</span>
            <button className="btn" type="button" onClick={() => setCaptured(true)}>
              <img src="/assets/camera.svg" alt="" width={16} height={16} />Capture now
            </button>
          </div>
        </section>
        <div className="side-stack">
          <section className="card steps">
            <h2>How scanning works</h2>
            <div className="step"><div className="step-num">1</div><div><strong>Frame the card</strong><span>Place one card inside the guide.</span></div></div>
            <div className="step"><div className="step-num">2</div><div><strong>Hold for 3 seconds</strong><span>Auto-recognition reads the artwork.</span></div></div>
            <div className="step"><div className="step-num">3</div><div><strong>Review details</strong><span>Confirm set, grade, and price.</span></div></div>
          </section>
          <section className="card fallback">
            <img src="/assets/keyboard.svg" alt="" width={24} height={24} />
            <h2>Camera not available?</h2>
            <p>Add card details yourself or upload front and back images.</p>
            <button className="btn btn-primary btn-block" type="button" onClick={() => open('editor')}>Manual Data Input</button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                toast('Card images added. Review the recognized details.');
                open('editor');
              }}
            >
              <img src="/assets/upload.svg" alt="" width={16} height={16} />Upload card images
            </button>
          </section>
        </div>
      </div>
    </>
  );
}
