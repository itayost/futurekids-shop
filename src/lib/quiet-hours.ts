// Quiet hours for outgoing messages, Israel time.
//
// isQuietHours(date): marketing email. Nothing is sent from Friday 16:00 until
// Saturday 21:30 (Shabbat). Senders are pull-based, so skipped sends simply go
// out on the next allowed cron run; welcome emails signed up during quiet hours
// are marked owed (welcome_sent_at NULL) and delivered by the cron afterwards.
//
// isWhatsAppQuietHours(date): WhatsApp messages started by the shop. Quiet
// every day from 21:00 until 08:00, plus the same Shabbat window as email.
// Applies to every message the shop starts, not to the opt-out confirmation.

const QUIET_START_MINUTES = 16 * 60;
const QUIET_END_MINUTES = 21 * 60 + 30;

const WHATSAPP_NIGHT_START_MINUTES = 21 * 60;
const WHATSAPP_NIGHT_END_MINUTES = 8 * 60;

// Constructing an Intl.DateTimeFormat is expensive; build it once and reuse
// (instances are immutable, so sharing is safe).
const JERUSALEM_TIME = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Jerusalem',
  weekday: 'short',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
});

function jerusalemParts(date: Date): { weekday: string; minutes: number } {
  const parts = JERUSALEM_TIME.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return {
    weekday: get('weekday'),
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
  };
}

function isShabbat({ weekday, minutes }: { weekday: string; minutes: number }): boolean {
  if (weekday === 'Fri') return minutes >= QUIET_START_MINUTES;
  if (weekday === 'Sat') return minutes < QUIET_END_MINUTES;
  return false;
}

export function isQuietHours(date: Date): boolean {
  return isShabbat(jerusalemParts(date));
}

export function isWhatsAppQuietHours(date: Date): boolean {
  const parts = jerusalemParts(date);
  return (
    isShabbat(parts) ||
    parts.minutes >= WHATSAPP_NIGHT_START_MINUTES ||
    parts.minutes < WHATSAPP_NIGHT_END_MINUTES
  );
}
