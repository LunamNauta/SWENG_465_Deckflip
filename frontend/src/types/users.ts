// Shapes the backend's /api/users endpoints send (see backend/src/api/users/users.controller.ts)

// A user, without their password hash
export interface User {
  id: number;
  username: string;
  email: string;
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
