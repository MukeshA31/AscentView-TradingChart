export type AuthModalMode =
  | 'login'
  | 'signup'
  | 'otp'
  | 'forgot'
  | 'reset'
  | 'session_invalidated'
  | null;

export interface OtpChallenge {
  challengeId: string;
  localAdminLogin?: boolean;
  email: string;
  purpose: 'registration' | 'login' | 'google_login' | 'password_reset';
  expiresAt: number;
  resendAvailableAt: number;
}

export interface DeviceSessionInfo {
  id: string;
  deviceId: string;
  deviceName: string;
  browser: string;
  os: string;
  status: 'active' | 'revoked';
  createdAt: number;
  lastActivityAt: number;
}

export interface PendingProtectedAction {
  label: string;
  execute: () => void;
}
