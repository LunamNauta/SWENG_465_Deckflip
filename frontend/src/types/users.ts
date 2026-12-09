// Shapes the backend's /api/users endpoints send (see backend/src/api/users/users.controller.ts)

// A user, without their password hash
export interface User {
  id: number;
  username: string; // The sign-in name and storefront address. Can't be changed
  email: string;
  displayName: string | null; // What the app shows for this person. null = show the username
  avatarUrl: string | null; // The profile picture's address on the backend, or null without one
  created_at?: string; // Only sign up sends this
}

// POST /api/users (sign up) and POST /api/users/login (sign in)
export interface AuthResponse {
  token: string;
  refreshToken: string;
  user: User;
  message?: string; // Only sign in sends this
}

// GET /api/users/verify. user is the decoded JWT
export interface VerifyResponse {
  valid: true;
  user: {
    id: number;
    username: string;
    iat: number; // When the token was issued (seconds since 1970)
    exp: number; // When the token expires (seconds since 1970)
  };
}

// PUT /api/users/me. Send only what changes. An empty displayName clears it
export interface ProfileChange {
  displayName?: string | null;
  email?: string;
}

// PUT /api/users/me/password
export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
  remember: boolean; // Whether this device stays signed in for 30 days (true) or 12 hours (false)
}
