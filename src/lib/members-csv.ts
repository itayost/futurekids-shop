// CSV export of the club members list (pure, testable). Prefixed with a BOM
// so Hebrew renders correctly when Excel opens the file.

export interface MemberCsvRow {
  // null for someone who gets only WhatsApp.
  email: string | null;
  first_name: string | null;
  // null for an address that was blocked without joining.
  created_at: string | null;
  unsubscribed_at: string | null;
  // The number that gets the WhatsApp messages, as it is dialled.
  whatsapp: string | null;
}

function escapeCsvField(value: string): string {
  // Excel executes leading =, +, -, @ (and tab/CR) as formulas - neutralize
  // so a member-supplied name cannot run code when the export is opened.
  const guarded = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(guarded)) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export function buildMembersCsv(members: MemberCsvRow[]): string {
  const header = ['אימייל', 'שם', 'תאריך הצטרפות', 'סטטוס', 'וואטסאפ'];
  const lines = members.map((m) =>
    [
      m.email ?? '',
      m.first_name || '',
      m.created_at ? new Date(m.created_at).toLocaleDateString('he-IL') : '',
      m.unsubscribed_at ? 'הוסר' : 'פעיל',
      m.whatsapp ?? '',
    ]
      .map(escapeCsvField)
      .join(',')
  );
  return '﻿' + [header.join(','), ...lines].join('\r\n');
}
