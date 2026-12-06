// Profile photo cropper: drag and zoom the picked image inside a circle, then save it as a small JPEG (util/avatar.tsx)
import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { cropAvatar } from '../../util/avatar';

const FRAME = 280;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const START_ZOOM = 1.4;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function clampOffset(x: number, y: number, width: number, height: number) {
  return {
    x: clamp(x, FRAME - width, 0),
    y: clamp(y, FRAME - height, 0),
  };
}

export function PhotoAdjust({
  file,
  onCancel,
  onSave,
}: {
  file: File;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const [src, setSrc] = useState('');
  const [natural, setNatural] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  const cover = natural.width > 0 ? Math.max(FRAME / natural.width, FRAME / natural.height) : 1;
  const display = {
    width: natural.width * cover * zoom,
    height: natural.height * cover * zoom,
  };

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      URL.revokeObjectURL(url);
      dialog?.close();
    };
  }, [file]);

  function place(image: HTMLImageElement) {
    const nextCover = Math.max(FRAME / image.naturalWidth, FRAME / image.naturalHeight);
    const width = image.naturalWidth * nextCover * START_ZOOM;
    const height = image.naturalHeight * nextCover * START_ZOOM;
    setNatural({ width: image.naturalWidth, height: image.naturalHeight });
    setZoom(START_ZOOM);
    setOffset({ x: (FRAME - width) / 2, y: (FRAME - height) / 2 });
  }

  function zoomAroundCenter(next: number) {
    const nextZoom = clamp(next, MIN_ZOOM, MAX_ZOOM);
    const prevWidth = display.width;
    const prevHeight = display.height;
    const centerX = prevWidth > 0 ? (FRAME / 2 - offset.x) / prevWidth : 0.5;
    const centerY = prevHeight > 0 ? (FRAME / 2 - offset.y) / prevHeight : 0.5;
    const width = natural.width * cover * nextZoom;
    const height = natural.height * cover * nextZoom;
    setZoom(nextZoom);
    setOffset(clampOffset(FRAME / 2 - centerX * width, FRAME / 2 - centerY * height, width, height));
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) return;
    setOffset(clampOffset(
      start.ox + event.clientX - start.x,
      start.oy + event.clientY - start.y,
      display.width,
      display.height,
    ));
  }

  function onPointerUp() {
    drag.current = null;
  }

  // Keyboard users move the photo with the arrow keys and zoom with + and -
  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const step = 12;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const move = moves[event.key];
    if (move) {
      setOffset((current) => clampOffset(current.x + move[0], current.y + move[1], display.width, display.height));
    }
    else if (event.key === '+' || event.key === '=') zoomAroundCenter(zoom + 0.15);
    else if (event.key === '-') zoomAroundCenter(zoom - 0.15);
    else return;
    event.preventDefault();
  }

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomAroundCenter(zoom + (event.deltaY > 0 ? -0.12 : 0.12));
    };
    frame.addEventListener('wheel', onWheel, { passive: false });
    return () => frame.removeEventListener('wheel', onWheel);
  });

  return (
    <dialog
      ref={dialogRef}
      className="photo-adjust"
      aria-labelledby="photo-adjust-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id="photo-adjust-title">Position your photo</h2>
      <p>Drag to move it. Zoom in when you need to slide it up or down.</p>
      <div
        ref={frameRef}
        className="photo-frame"
        tabIndex={0}
        role="group"
        aria-label="Photo position. Use the arrow keys to move it, plus and minus to zoom."
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {src ? (
          <img
            ref={imageRef}
            src={src}
            alt=""
            draggable={false}
            onLoad={(event) => place(event.currentTarget)}
            style={{ left: offset.x, top: offset.y, width: display.width, height: display.height }}
          />
        ) : null}
      </div>
      <label className="photo-zoom">
        Zoom
        <input
          type="range"
          min={MIN_ZOOM}
          max={MAX_ZOOM}
          step={0.05}
          value={zoom}
          aria-valuetext={`${Math.round(zoom * 100)} percent`}
          onChange={(event) => zoomAroundCenter(Number(event.target.value))}
        />
      </label>
      <div className="photo-adjust-actions">
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
        <button
          className="btn btn-solid"
          type="button"
          onClick={() => {
            const image = imageRef.current;
            if (!image || !image.complete || display.width === 0) return;
            onSave(cropAvatar(image, FRAME, offset.x, offset.y, display.width, display.height));
          }}
        >
          Use photo
        </button>
      </div>
    </dialog>
  );
}
