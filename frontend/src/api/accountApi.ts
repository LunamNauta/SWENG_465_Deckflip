// The signed-in user's own account: display name, email, password and profile picture (backend: users.controller.ts).
// Each call that changes the user answers with the updated user, which the caller saves with updateSessionUser (auth/session.ts)
import { apiRequest } from './apiHelper';
import type { AuthResponse, PasswordChange, ProfileChange, User } from '../types/users';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

// The account as the backend has it now. Picks up changes made on another device
export function getAccount(): Promise<User> {
  return apiRequest<User>('/api/users/me');
}

// Change the display name and/or email. Rejects with the backend's message, e.g. when the email is already taken
export function updateProfile(change: ProfileChange): Promise<User> {
  return apiRequest<User>('/api/users/me', 'PUT', JSON_HEADERS, change);
}

// Change the password. Needs the current one. Every other device is signed out, so the answer is a new session for this one:
// save it with saveSession (auth/session.ts), or the next request here would be refused
export function changePassword(change: PasswordChange): Promise<AuthResponse> {
  return apiRequest<AuthResponse>('/api/users/me/password', 'PUT', JSON_HEADERS, change);
}

// Save the profile picture. The image file itself is the request body
export function uploadAvatar(image: Blob): Promise<User> {
  return apiRequest<User>('/api/users/me/avatar', 'PUT', { 'Content-Type': image.type }, image);
}

export function removeAvatar(): Promise<User> {
  return apiRequest<User>('/api/users/me/avatar', 'DELETE');
}
