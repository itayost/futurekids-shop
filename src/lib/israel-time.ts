// Building a formatter is slow, and one can serve every call.
const PARTS = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });

// The date on an Israeli calendar, "2026-12-31". Days compare as text.
export function israelDay(date: Date): string {
  const parts = PARTS.formatToParts(date);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
