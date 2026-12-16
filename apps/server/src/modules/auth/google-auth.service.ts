import crypto from 'crypto';
import { config } from '../../config';

export interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  firstName: string;
  lastName: string;
}

type GoogleVerifierFn = (idToken: string) => Promise<VerifiedGoogleProfile>;

let jwksCache: { keys: any[]; fetchedAt: number } | null = null;
let customVerifierForTest: GoogleVerifierFn | null = null;

export function setGoogleVerifierForTest(fn: GoogleVerifierFn | null): void {
  customVerifierForTest = fn;
}

function base64UrlDecode(str: string): Buffer {
  const pad = (4 - (str.length % 4)) % 4;
  return Buffer.from(str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

async function fetchGoogleJwks(): Promise<any[]> {
  if (jwksCache && Date.now() - jwksCache.fetchedAt < 3600_000) {
    return jwksCache.keys;
  }
  const res = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!res.ok) {
    throw new Error('Failed to fetch Google JWKS certificates');
  }
  const data = (await res.json()) as { keys?: any[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  jwksCache = { keys, fetchedAt: Date.now() };
  return keys;
}

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedGoogleProfile> {
  if (customVerifierForTest) {
    return customVerifierForTest(idToken);
  }

  if (!config.auth.googleClientId) {
    throw new Error('GOOGLE_OAUTH_NOT_CONFIGURED');
  }

  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid Google ID token format');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as { alg?: string; kid?: string };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    given_name?: string;
    family_name?: string;
    exp?: number;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported Google token algorithm');
  }

  const keys = await fetchGoogleJwks();
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) {
    throw new Error('Matching Google signing key not found');
  }

  const publicKey = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const isValid = crypto.verify(
    'RSA-SHA256',
    Buffer.from(`${headerB64}.${payloadB64}`),
    publicKey,
    base64UrlDecode(sigB64)
  );
  if (!isValid) {
    throw new Error('Invalid Google token signature');
  }

  const validIssuers = new Set(['https://accounts.google.com', 'accounts.google.com']);
  if (!payload.iss || !validIssuers.has(payload.iss)) {
    throw new Error('Invalid Google token issuer');
  }
  if (payload.aud !== config.auth.googleClientId) {
    throw new Error('Invalid Google token audience');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Google ID token expired');
  }
  if (!payload.sub || !payload.email || payload.email_verified !== true) {
    throw new Error('Google account email is not verified');
  }

  const fullName = payload.name || payload.email.split('@')[0];
  const nameParts = fullName.trim().split(/\s+/);
  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: true,
    fullName,
    firstName: payload.given_name || nameParts[0] || 'Trader',
    lastName: payload.family_name || nameParts.slice(1).join(' ') || '',
  };
}
