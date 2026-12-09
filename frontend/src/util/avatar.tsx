// Profile pictures. The picture lives on the backend (PUT /api/users/me/avatar), so it follows the account to every device.
// The signed-in user's address for it is in the saved session user (auth/session.ts), so every <AvatarFace> updates the moment it changes.
import { initials, useSessionUser } from '../auth/session';

// Where the backend lives. Empty means the same origin (Vite proxies /api to the backend in dev). Same setting as api/apiHelper.ts
const BASE_URL = import.meta.env.VITE_API_URL ?? '';

// Pictures saved in this browser before they were kept on the backend ('deckflip-avatar:<userId>')
const legacyKey = (userId: number) => `deckflip-avatar:${userId}`;

// The picture this browser kept before the backend did, as a data URL, or null
export function readLegacyAvatar(userId: number): string | null {
  try {
    return localStorage.getItem(legacyKey(userId));
  }
  catch {
    return null;
  }
}

export function clearLegacyAvatar(userId: number): void {
  try {
    localStorage.removeItem(legacyKey(userId));
  }
  catch {
    // Nothing to clear
  }
}

// A data URL ('data:image/jpeg;base64,...') as a file to upload, or null if it isn't one
export function dataUrlToBlob(dataUrl: string): Blob | null {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
  if (!match?.[1] || !match[2]) return null;
  try {
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1] });
  }
  catch {
    return null;
  }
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

// The user's picture, or their initials. Shows the signed-in user's picture when userId is theirs
export function AvatarFace({ userId, name, className }: { userId: number | undefined; name: string; className: string }) {
  const account = useSessionUser();
  const src = account && account.id === userId && account.avatarUrl ? `${BASE_URL}${account.avatarUrl}` : null;
  return (
    <span className={className}>
      {src ? <img src={src} alt="" /> : initials(name)}
    </span>
  );
}

// Anyone's picture, from the address the backend sent with them (avatarUrl), or their initials when they have none
export function PublicAvatar({ avatarUrl, name, className }: { avatarUrl: string | null | undefined; name: string; className: string }) {
  return (
    <span className={className} aria-hidden="true">
      {avatarUrl ? <img src={`${BASE_URL}${avatarUrl}`} alt="" /> : initials(name)}
    </span>
  );
}
