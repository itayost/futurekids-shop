/** Text and checks shared by the admin WhatsApp routes. */
export const CAMPAIGN_ERROR = {
  notConfigured: 'הוואטסאפ עוד לא מוגדר באתר.',
  badRequest: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.',
  notADraft: 'ההודעה הזאת כבר נשלחה לאישור, נמחקה, או השתנתה במסך אחר.',
} as const;

/** The database compares counts and ids as 32-bit integers. */
const MAX_ID = 2_147_483_647;

const POSITIVE_INTEGER = /^[1-9]\d*$/;

/** A positive integer a number can hold exactly, from text; null for anything else. */
export function parsePositiveId(text: string | null): number | null {
  if (text === null || !POSITIVE_INTEGER.test(text)) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) && value <= MAX_ID ? value : null;
}

export function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_ID;
}

/** The `phone` text of a JSON body, as typed; null when there is none. */
export async function readPhone(request: Request): Promise<string | null> {
  try {
    const body = (await request.json()) as { phone?: unknown } | null;
    return body && typeof body.phone === 'string' ? body.phone : null;
  } catch {
    return null;
  }
}
