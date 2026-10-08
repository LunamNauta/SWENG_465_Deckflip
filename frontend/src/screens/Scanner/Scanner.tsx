// Scanner screen: camera capture or manual entry. Both lead to Editor
import { useEffect, useState, useRef } from 'react';
import { useNavigate } from 'react-router';
import { apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../GlobalComponents/PageHeader';
import { useUi } from '../../GlobalComponents/UiContext';
import type { AuthResponse } from '../../types/users';

export function Scanner() {
  const navigate = useNavigate();
  const { toast } = useUi();

  const [captured, setCaptured] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Initialize camera
  useEffect(() => {
    let cancelled = false;

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Camera API is not available.');
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;

          // Explicitly wait for the video metadata so that
          // videoWidth/videoHeight are available for capture.
          videoRef.current.onloadedmetadata = async () => {
            try {
              await videoRef.current?.play();
              setCameraReady(true);
            } catch (error) {
              console.error('Unable to start video playback:', error);
            }
          };
        }
      } catch (err) {
        console.error('Error accessing the camera:', err);
        toast('Unable to access the camera.');
      }
    };

    startCamera();

    return () => {
      cancelled = true;

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [toast]);

  // Navigate after successful capture sequence
  useEffect(() => {
    if (!captured) return;

    const timer = window.setTimeout(() => {
      navigate('/editor');
    }, 700);

    return () => window.clearTimeout(timer);
  }, [captured, navigate]);

  const handleCapture = async () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas) return;

    if (!video.videoWidth || !video.videoHeight) {
      toast('Camera is not ready yet.');
      return;
    }

    try {
      // Capture using the camera's actual native resolution.
      const width = video.videoWidth;
      const height = video.videoHeight;

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');

      if (!ctx) {
        toast('Unable to capture the camera image.');
        return;
      }

      ctx.drawImage(video, 0, 0, width, height);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob(resolve, 'image/jpeg', 0.9);
      });

      if (!blob) {
        toast('Unable to create the captured image.');
        return;
      }

      // Your endpoint expects the RAW IMAGE BINARY as req.body.
      // Do NOT use FormData here.
      const data = await apiRequest<AuthResponse>('/api/external/cardsight-identify-card', 'POST', {'Content-Type': 'image/jpeg'}, blob);
      console.log('Card identification result:', data);

      // Trigger the UI transition only after the API succeeds.
      setCaptured(true);
    } catch (error) {
      console.error('Error capturing/uploading image:', error);
      toast('Failed to identify the scanned card.');
    }
  };

  return (
    <>
      <PageHeader
        title="Card scanner & upload"
        subtitle="Capture a card to identify its set, printing, condition, and current market value."
      />

      <div className="workspace">
        <section className="card capture">
          <div className="capture-head">
            <div className="live">
              <img
                src="/assets/live.svg"
                alt=""
                width={9}
                height={9}
              />
              CAMERA LIVE
            </div>

            <span className="pill pill-green">
              <img
                src="/assets/dot-green.svg"
                alt=""
                width={6}
                height={6}
              />
              Auto-recognition on
            </span>
          </div>

          <div className="camera">
            <video
              ref={videoRef}
              className="camera-photo"
              autoPlay
              playsInline
              muted
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'contain',
                display: 'block',
                backgroundColor: '#000',
              }}
            />

            <canvas
              ref={canvasRef}
              style={{ display: 'none' }}
            />

            <div className="guide" aria-hidden="true" />

            <div className="progress-card">
              <div className="progress-label">
                <span>Recognizing card…</span>
                <b>{captured ? '3.0s / 3s' : '2.1s / 3s'}</b>
              </div>

              <div className="track">
                <span
                  style={
                    captured
                      ? { width: '100%' }
                      : undefined
                  }
                />
              </div>
            </div>
          </div>

          <div className="capture-foot">
            <span>
              Align all four corners · Avoid glare · Hold steady
            </span>

            <button
              className="btn"
              type="button"
              onClick={handleCapture}
              disabled={!cameraReady || captured}
            >
              <img
                src="/assets/camera.svg"
                alt=""
                width={16}
                height={16}
              />
              {cameraReady ? 'Capture now' : 'Starting camera…'}
            </button>
          </div>
        </section>

        <div className="side-stack">
          <section className="card steps">
            <h2>How scanning works</h2>

            <div className="step">
              <div className="step-num">1</div>
              <div>
                <strong>Frame the card</strong>
                <span>Place one card inside the guide.</span>
              </div>
            </div>

            <div className="step">
              <div className="step-num">2</div>
              <div>
                <strong>Hold for 3 seconds</strong>
                <span>Auto-recognition reads the artwork.</span>
              </div>
            </div>

            <div className="step">
              <div className="step-num">3</div>
              <div>
                <strong>Review details</strong>
                <span>Confirm set, grade, and price.</span>
              </div>
            </div>
          </section>

          <section className="card fallback">
            <img
              src="/assets/keyboard.svg"
              alt=""
              width={24}
              height={24}
            />

            <h2>Camera not available?</h2>

            <p>
              Add card details yourself or upload front and back images.
            </p>

            <button
              className="btn btn-primary btn-block"
              type="button"
              onClick={() => navigate('/editor')}
            >
              Manual Data Input
            </button>

            <button
              className="btn"
              type="button"
              onClick={() => {
                toast('Card images added. Review the recognized details.');
                navigate('/editor');
              }}
            >
              <img
                src="/assets/upload.svg"
                alt=""
                width={16}
                height={16}
              />
              Upload card images
            </button>
          </section>
        </div>
      </div>
    </>
  );
}
