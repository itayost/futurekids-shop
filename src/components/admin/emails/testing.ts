import type { EmailsPayload } from '@/lib/email-campaigns/admin-types';
import type { EmailListRow } from '@/lib/email-campaigns/types';
import { answer, type Call } from '../testing';

// Test helpers only: one row of the list, and a stand-in for the email part
// of the admin API.

export function anEmail(id: number, over: Partial<EmailListRow> = {}): EmailListRow {
  return {
    id,
    name: 'ספרים למתנה',
    subject: 'ספרים למתנה',
    imageUrl: null,
    status: 'done',
    note: '',
    dryRun: false,
    updatedAt: '2026-12-06T08:00:00.000Z',
    startedAt: '2026-12-06T09:00:00.000Z',
    finishedAt: '2026-12-06T09:30:00.000Z',
    total: 803,
    handled: 803,
    sent: 803,
    clicked: 96,
    ...over,
  };
}

const ROOT = '/api/admin/emails';

interface Start {
  emails?: EmailListRow[];
  audiences?: EmailsPayload['audiences'];
  dryRun?: boolean;
  senderReady?: boolean;
}

export function fakeEmails(start: Start = {}) {
  const fake = {
    emails: start.emails ?? [],
    audiences: start.audiences ?? { all: 841, nonBuyers: 600 },
    dryRun: start.dryRun ?? false,
    senderReady: start.senderReady ?? true,
    // What the next request of this kind answers, instead of working.
    next: {} as Record<string, { status: number; body: unknown } | 'network'>,
    handle: (call: Call): Response => {
      const key = `${call.method} ${call.path.slice(ROOT.length)}`;
      const planned = fake.next[key];
      if (planned) {
        delete fake.next[key];
        if (planned === 'network') throw new TypeError('Failed to fetch');
        return answer(planned.status, planned.body);
      }
      if (key === 'GET ') {
        return answer(200, { emails: fake.emails, audiences: fake.audiences, dryRun: fake.dryRun, quiet: false, senderReady: fake.senderReady });
      }
      if (key === 'GET /attention') return answer(200, { stopped: fake.emails.some(({ status }) => status === 'paused') });
      const resume = /^POST \/(\d+)\/resume$/.exec(key);
      if (resume) {
        const id = Number(resume[1]);
        fake.emails = fake.emails.map((row) => (row.id === id ? { ...row, status: 'sending', note: '' } : row));
        return answer(200, { ok: true });
      }
      return answer(404, { error: 'not found' });
    },
  };
  return fake;
}

export type FakeEmails = ReturnType<typeof fakeEmails>;
