export interface InboundMessage {
  wamid: string;
  /** Raw digits-only international number as Meta sends it. Not normalised here. */
  from: string;
  /** The business phone number that received the message. */
  phoneNumberId: string;
  text: string;
  messageType: string;
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * The visible text of a message. A tapped quick reply carries its label in
 * `button.text` and nothing in `text.body`; an interactive reply carries it in
 * `interactive.button_reply.title`. Without these fallbacks a customer taps the
 * unsubscribe button and stays subscribed.
 */
function extractText(message: UnknownRecord): string {
  const { text, button, interactive } = message;

  if (isRecord(text) && typeof text.body === 'string') return text.body;
  if (isRecord(button) && typeof button.text === 'string') return button.text;
  if (isRecord(interactive) && isRecord(interactive.button_reply)) {
    const { title } = interactive.button_reply;
    if (typeof title === 'string') return title;
  }
  return '';
}

function parseMessage(raw: unknown, phoneNumberId: string): InboundMessage | null {
  if (!isRecord(raw)) return null;

  const wamid = nonEmptyString(raw.id);
  const from = nonEmptyString(raw.from);
  if (!wamid || !from) return null;

  return {
    wamid,
    from,
    phoneNumberId,
    text: extractText(raw),
    messageType: typeof raw.type === 'string' ? raw.type : '',
  };
}

function parseChangeValue(value: unknown): InboundMessage[] {
  if (!isRecord(value) || !Array.isArray(value.messages)) return [];

  const phoneNumberId = isRecord(value.metadata) ? nonEmptyString(value.metadata.phone_number_id) : null;
  if (!phoneNumberId) return [];

  return value.messages.flatMap((raw) => {
    const message = parseMessage(raw, phoneNumberId);
    return message ? [message] : [];
  });
}

function parseChange(change: unknown): InboundMessage[] {
  return isRecord(change) ? parseChangeValue(change.value) : [];
}

function parseEntry(entry: unknown): InboundMessage[] {
  if (!isRecord(entry) || !Array.isArray(entry.changes)) return [];
  return entry.changes.flatMap(parseChange);
}

/**
 * Meta sends message notifications and status notifications through the same
 * webhook. Only the former carry a `messages` array, so statuses yield nothing.
 *
 * Never throws. An unrecognised notification yields an empty list, because
 * returning a non-2xx to Meta triggers redelivery and eventually disables the
 * subscription. A malformed message is skipped without dropping its siblings.
 */
export function parseMetaWebhook(body: unknown): InboundMessage[] {
  if (!isRecord(body) || !Array.isArray(body.entry)) return [];
  return body.entry.flatMap(parseEntry);
}
