// Scanner screen: camera capture, image upload, or manual entry. A photo can hold one card or several: every card found
// goes to the Editor, which lists them for confirming. A successful scan leads to Editor
import { useEffect, useState, useRef } from 'react';
import type { ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError, apiRequest } from '../../api/apiHelper';
import { PageHeader } from '../../components/PageHeader';
import { useUi } from '../../components/UiContext';
import { Icon } from '../../components/Icon';
import type { ScanResponse, ScannedCard } from '../../types/scanner';
import { readScans } from '../../util/scanEntries';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

// The identify endpoint accepts a JPEG body. Other image types are drawn to a canvas and encoded as JPEG.
function imageFileToJpeg(file: File): Promise<Blob> {
  if (file.type === 'image/jpeg') return Promise.resolve(file);

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx || canvas.width === 0 || canvas.height === 0) {
        URL.revokeObjectURL(url);
        reject(new Error('unreadable'));
        return;
      }
      ctx.drawImage(image, 0, 0);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (blob) resolve(blob);
        else reject(new Error('encode'));
      }, 'image/jpeg', 0.9);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('unreadable'));
    };
    image.src = url;
  });
}

export function Scanner() {
  const navigate = useNavigate();
  const { toast } = useUi();

  const [captured, setCaptured] = useState(false);
  const [scans, setScans] = useState<ScannedCard[]>([]); // Every card found. Sent to Editor, so Pricing can use CardSight's ids
  const [foundCount, setFoundCount] = useState(0);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraProblem, setCameraProblem] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
        const denied = err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        setCameraProblem(
          denied
            ? 'Camera access is blocked. Allow it in your browser settings, or use one of the options on this page instead.'
            : 'No camera could be started on this device. Upload a photo or enter the card by hand instead.',
        );
        toast('Unable to access the camera.');
      }
    };

    // Comment this out to not have camera on during testing
    startCamera();

    return () => {
      cancelled = true;

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [toast]);

  useEffect(() => {
    return () => {
      if (uploadPreview) URL.revokeObjectURL(uploadPreview);
    };
  }, [uploadPreview]);

  // Navigate after successful capture sequence
  useEffect(() => {
    if (!captured) return;

    const timer = window.setTimeout(() => {
      navigate('/editor', { state: { scans } });
    }, 700);

    return () => window.clearTimeout(timer);
  }, [captured, scans, navigate]);

  async function identifyImage(blob: Blob): Promise<boolean> {
    if (blob.size > MAX_IMAGE_BYTES) {
      toast('Choose an image smaller than 10 MB.');
      return false;
    }

    setScanning(true);
    try {
      // The endpoint expects the raw JPEG bytes as the request body.
      const data = await apiRequest<ScanResponse>(
        '/api/external/cardsight-identify-cards',
        'POST',
        { 'Content-Type': 'image/jpeg' },
        blob,
      );
      const cards = readScans(data);
      if (cards.length < 1) {
        toast('No card was found in that image.');
        return false;
      }

      // Send every card to the Editor. A card CardSight did not recognise still goes, with its photo, to be filled in by hand
      const recognised = cards.filter((card) => card.cardsightId !== null).length;
      if (recognised === 0) toast(cards.length === 1 ? 'Could not recognize the card. Enter it in the Editor.' : 'Could not recognize any of the cards. Enter them in the Editor.');
      else if (recognised < cards.length) toast(`Recognized ${recognised} of ${cards.length} cards. Fill in the rest in the Editor.`);
      setScans(cards);
      setFoundCount(cards.length);

      setCaptured(true);
      return true;
    } catch (error) {
      console.error('Error identifying card image:', error);
      toast(error instanceof ApiError && error.status === 429
        ? 'The card recognition service is busy. Try again in a moment.'
        : 'Failed to identify the scanned cards.');
      return false;
    } finally {
      setScanning(false);
    }
  }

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

      await identifyImage(blob);
    } catch (error) {
      console.error('Error capturing image:', error);
      toast('Unable to capture the camera image.');
    }
  };

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || scanning || captured) return;

    if (!file.type.startsWith('image/')) {
      toast('Choose an image file.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast('Choose an image smaller than 10 MB.');
      return;
    }

    try {
      const blob = await imageFileToJpeg(file);
      setUploadPreview((current) => {
        if (current) URL.revokeObjectURL(current);
        return URL.createObjectURL(blob);
      });
      const identified = await identifyImage(blob);
      if (!identified) {
        setUploadPreview((current) => {
          if (current) URL.revokeObjectURL(current);
          return null;
        });
      }
    } catch (error) {
      console.error('Error reading uploaded image:', error);
      toast('That image could not be read. Use a JPEG or PNG.');
    }
  }

  return (
    <>
      <PageHeader
        title="Card scanner & upload"
        subtitle="Capture one card or a whole spread of them to identify each one's set, printing, condition, and current market value."
      />

      <div className="workspace">
        <section className="card capture">
          <div className="capture-head">
            <div className="live">
              <span className={cameraReady ? 'live-dot is-on' : 'live-dot'} aria-hidden="true" />
              {cameraProblem ? 'CAMERA OFF' : cameraReady ? 'CAMERA LIVE' : 'STARTING CAMERA'}
            </div>

            <span className="pill pill-green">
              <span className="pill-dot" />
              Auto-recognition on
            </span>
          </div>

          <div className={cameraProblem && !uploadPreview ? 'camera is-failed' : 'camera'}>
            {cameraProblem && !uploadPreview ? (
              <div className="camera-problem" role="alert">
                <Icon name="camera-off" size={30} />
                <strong>Camera unavailable</strong>
                <p>{cameraProblem}</p>
              </div>
            ) : null}
            {cameraReady && !uploadPreview && !captured ? (
              <div className="camera-guide" aria-hidden="true"><i /><i /><i /><i /></div>
            ) : null}
            {scanning || captured ? (
              <div className="camera-overlay" role="status">
                {scanning ? <><span className="scan-line" aria-hidden="true" /><span className="spinner" aria-hidden="true" />Finding and identifying your cards…</> : <><Icon name="check-circle" size={26} />{foundCount === 1 ? 'Card found.' : `${foundCount} cards found.`} Opening the editor…</>}
              </div>
            ) : null}
            <video
              ref={videoRef}
              className="camera-photo"
              autoPlay
              playsInline
              muted
              aria-label="Live camera preview. Use Manual data input if you can't use the camera."
              style={{ display: uploadPreview || cameraProblem ? 'none' : 'block' }}
            />
            {uploadPreview ? (
              <img
                className="camera-photo"
                src={uploadPreview}
                alt="Uploaded card"
              />
            ) : null}

            <canvas
              ref={canvasRef}
              style={{ display: 'none' }}
            />
          </div>

          <div className="capture-foot">
            <span>
              Show every card in full · Avoid glare · Hold steady
            </span>

            <button
              className={scanning && !uploadPreview ? 'btn btn-primary is-busy' : 'btn btn-primary'}
              type="button"
              onClick={handleCapture}
              disabled={!cameraReady || captured || scanning || uploadPreview != null}
            >
              {scanning && !uploadPreview ? null : <Icon name="camera" size={16} />}
              {scanning && !uploadPreview ? 'Scanning…' : cameraProblem ? 'Camera unavailable' : cameraReady ? 'Capture now' : 'Starting camera…'}
            </button>
          </div>
        </section>

        <div className="side-stack">
          <section className="card steps">
            <h2>How scanning works</h2>

            <div className="step">
              <div className="step-num">1</div>
              <div>
                <strong>Frame your cards</strong>
                <span>One card, or several laid flat in a row or grid with a little space between them.</span>
              </div>
            </div>

            <div className="step">
              <div className="step-num">2</div>
              <div>
                <strong>Capture it</strong>
                <span>We find each card in the photo and read its artwork to find the match.</span>
              </div>
            </div>

            <div className="step">
              <div className="step-num">3</div>
              <div>
                <strong>Review details</strong>
                <span>Open each card to confirm set, grade, and price.</span>
              </div>
            </div>
          </section>

          <section className="card fallback">
            <Icon name="keyboard" size={24} />

            <h2>Camera not available?</h2>

            <p>
              Add the card details yourself, or upload a photo of the card.
            </p>

            <button
              className="btn btn-primary btn-block"
              type="button"
              onClick={() => navigate('/editor')}
            >
              <Icon name="keyboard" size={16} />Manual data input
            </button>

            <button
              className={scanning && uploadPreview ? 'btn btn-block is-busy' : 'btn btn-block'}
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={scanning || captured}
            >
              {scanning && uploadPreview ? null : <Icon name="upload" size={16} />}
              {scanning && uploadPreview ? 'Scanning…' : 'Upload a card photo'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              hidden
              onChange={handleUpload}
            />
          </section>
        </div>
      </div>
    </>
  );
}
