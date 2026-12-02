// The buyer's hashed email and phone, for Meta's event matching. Only SHA-256
// hashes ever reach the browser's tracking code, never the details themselves.
export interface UserData {
  email_address?: string;
  phone_number?: string;
}

const HASH = /^[a-f0-9]{64}$/;
const STORAGE_KEY = 'purchase_user_data';

const isHash = (value: unknown): value is string => typeof value === 'string' && HASH.test(value);

export function parseUserData(value: unknown): UserData | null {
  if (typeof value !== 'object' || value === null) return null;
  const { email_address: email, phone_number: phone } = value as Record<string, unknown>;
  if (!isHash(email) && !isHash(phone)) return null;
  return {
    ...(isHash(email) ? { email_address: email } : {}),
    ...(isHash(phone) ? { phone_number: phone } : {}),
  };
}

// Carries the hashes from checkout to the success page through iCount, in this
// tab only, so the verify route's answer stays free of personal details.
export function saveUserData(orderId: string, userData: UserData): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ orderId, userData }));
  } catch {
    // Storage blocked: the purchase is reported without them.
  }
}

// Read once: whatever was saved is gone afterwards.
export function takeUserData(orderId: string): UserData | null {
  try {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
    const parsed: unknown = JSON.parse(saved ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { orderId: savedFor, userData } = parsed as Record<string, unknown>;
    return savedFor === orderId ? parseUserData(userData) : null;
  } catch {
    return null;
  }
}
