// Profile photos. Saved in this browser's localStorage per user ('deckflip-avatar:<userId>'), never sent to the backend.
// The 'deckflip-avatar' event updates every <AvatarFace> on screen when the photo changes
import { useEffect, useState } from 'react';
import { initials } from '../auth/session';

const avatarKey = (userId: number) => `deckflip-avatar:${userId}`;

export function readAvatar(userId: number | undefined): string | null {
  if (userId == null) return null;
  return localStorage.getItem(avatarKey(userId));
}

export function saveAvatar(userId: number, dataUrl: string): void {
  localStorage.setItem(avatarKey(userId), dataUrl);
  window.dispatchEvent(new Event('deckflip-avatar'));
}

export function clearAvatar(userId: number): void {
  localStorage.removeItem(avatarKey(userId));
  window.dispatchEvent(new Event('deckflip-avatar'));
}

export function useAvatar(userId: number | undefined): string | null {
  const [photo, setPhoto] = useState(() => readAvatar(userId));

  useEffect(() => {
    const sync = () => setPhoto(readAvatar(userId));
    sync();
    window.addEventListener('deckflip-avatar', sync);
    return () => window.removeEventListener('deckflip-avatar', sync);
  }, [userId]);

  return photo;
}

// Draw the circle the user positioned into a small square for storage.
export function cropAvatar(
  image: HTMLImageElement,
  frame: number,
  offsetX: number,
  offsetY: number,
  displayWidth: number,
  displayHeight: number,
): string {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not read that image.');
  const ratio = size / frame;
  context.drawImage(image, offsetX * ratio, offsetY * ratio, displayWidth * ratio, displayHeight * ratio);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export function AvatarFace({ userId, name, className }: { userId: number | undefined; name: string; className: string }) {
  const photo = useAvatar(userId);
  return (
    <span className={className}>
      {photo ? <img src={photo} alt="" /> : initials(name)}
    </span>
  );
}
