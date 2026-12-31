export const PROFILE_PIN_REGEX = /^[0-9]{6,10}$/;
export const PROFILE_PIN_HASH_REGEX = /^$|^[a-f0-9]{32}:[a-f0-9]{64}$/;
export const INVALID_PROFILE_PIN_ERROR = 'Password must be 6 to 10 numbers only.';

export function sanitizePinInput(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(0, 10);
}

export function validateProfilePin(pin: string): string | null {
  if (!PROFILE_PIN_REGEX.test(pin)) {
    return INVALID_PROFILE_PIN_ERROR;
  }
  return null;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

function generateSaltHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/**
 * Computes a salted SHA-256 hash stored as `${saltHex}:${digestHex}`.
 * Never stores the plain-text PIN.
 */
export async function hashProfilePin(pin: string, existingSalt?: string): Promise<string> {
  const salt = existingSalt || generateSaltHex();
  const digest = await sha256Hex(`${salt}:${pin}`);
  return `${salt}:${digest}`;
}

/**
 * Verifies a candidate PIN against a stored `${saltHex}:${digestHex}` hash
 * using a constant-time comparison.
 */
export async function verifyProfilePin(pin: string, storedHash: string): Promise<boolean> {
  if (!PROFILE_PIN_REGEX.test(pin) || !storedHash) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedDigest] = parts;
  if (!/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expectedDigest)) {
    return false;
  }

  const actualDigest = await sha256Hex(`${salt}:${pin}`);
  if (actualDigest.length !== expectedDigest.length) return false;

  let diff = 0;
  for (let i = 0; i < actualDigest.length; i++) {
    diff |= actualDigest.charCodeAt(i) ^ expectedDigest.charCodeAt(i);
  }
  return diff === 0;
}
