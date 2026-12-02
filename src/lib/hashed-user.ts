import crypto from 'crypto';
import type { UserData } from '@/lib/tracking/user-data';

// Server only. The one place customer details are normalized and hashed the way
// Meta asks for, so every event about a buyer carries the same hashes.

const PHONE = /^\d{8,15}$/;

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value.toLowerCase().trim()).digest('hex');
}

// Digits with the country code and no leading zeros. A number that starts with
// a single 0 is Israeli, and so is a mobile typed without that 0.
export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '').replace(/^00/, '');
  if (digits.startsWith('972')) return '972' + digits.slice(3).replace(/^0+/, '');
  if (digits.startsWith('0')) return '972' + digits.slice(1);
  if (/^5\d{8}$/.test(digits)) return '972' + digits;
  return digits;
}

// The buyer's details for the dataLayer. A value that can't be a real email or
// phone is left out: its hash would match nobody.
export function hashedUserData(buyer: { email: unknown; phone: unknown }): UserData {
  const email = typeof buyer.email === 'string' ? buyer.email : '';
  const phone = typeof buyer.phone === 'string' ? normalizePhone(buyer.phone) : '';
  return {
    ...(email.includes('@') ? { email_address: sha256(email) } : {}),
    ...(PHONE.test(phone) ? { phone_number: sha256(phone) } : {}),
  };
}
