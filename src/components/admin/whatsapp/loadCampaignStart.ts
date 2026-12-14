import type { MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';

export type Loaded =
  | { state: 'loading' }
  | { state: 'refused' }
  | { state: 'failed'; text: string }
  | { state: 'ready'; message: MarketingMessage; count: number };

const MESSAGES_URL = '/api/admin/whatsapp/messages';
const AUDIENCE_URL = '/api/admin/whatsapp/campaigns/audience';
const MESSAGES_ERROR = 'שגיאה בטעינת ההודעות';
const COUNT_ERROR = 'שגיאה בספירת הרשימה';

/** The JSON object an answer holds, or null when it holds anything else or cannot be read. */
export async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Loads the message and the count together; the person has to reach both. */
export async function loadCampaignStart(messageId: number): Promise<Loaded> {
  try {
    const [messagesRes, countRes] = await Promise.all([
      fetch(MESSAGES_URL),
      fetch(`${AUDIENCE_URL}?messageId=${messageId}`),
    ]);
    if (!messagesRes.ok) return { state: 'failed', text: MESSAGES_ERROR };
    const { messages } = (await messagesRes.json()) as MessagesPayload;
    const message = messages.find((m) => m.id === messageId);
    if (!message || message.status !== 'approved') return { state: 'refused' };

    const count = countRes.ok ? (await readJson(countRes))?.count : undefined;
    if (typeof count !== 'number') return { state: 'failed', text: COUNT_ERROR };
    return { state: 'ready', message, count };
  } catch {
    return { state: 'failed', text: MESSAGES_ERROR };
  }
}
