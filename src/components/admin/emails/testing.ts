import type { EmailsPayload } from '@/lib/email-campaigns/admin-types';
import { emailProblems } from '@/lib/email-campaigns/content';
import type { EmailCampaign, EmailContent, EmailListRow, EmailResults } from '@/lib/email-campaigns/types';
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
    bounced: 0,
    clicked: 96,
    ...over,
  };
}

export function someResults(over: Partial<EmailResults> = {}): EmailResults {
  return { total: 807, sent: 807, dryRun: 0, failed: 0, unknown: 0, skipped: 0, cancelled: 0, bounced: 4, clicked: 96, unsubscribed: 3, complained: 0, removed: 3, ...over };
}

export const CHANGED_TEXT = 'המייל כבר נשלח, נמחק או השתנה במסך אחר. כדאי לרענן את העמוד.';
export const PICTURE_TEXT = 'התמונה צריכה להיות JPG או PNG.';

const FULL: EmailContent = {
  name: 'חנוכה: חידה לכל ערב',
  subject: 'חידה חדשה לכל ערב של חנוכה',
  preheader: 'שמונה נרות, שמונה חידות',
  headline: 'חידה לכל נר',
  body: 'היי «שם פרטי»,\n\nבחנוכה הזה יש לנו הצעה למשחק קטן.',
  buttonLabel: 'להציץ בספר',
  buttonUrl: 'https://www.kidcode.org.il/riddles',
  imageUrl: null,
};

/** One email as the server holds it, a draft unless said otherwise. */
export function aCampaign(id: number, over: Partial<EmailCampaign> = {}, content: Partial<EmailContent> = {}): EmailCampaign {
  return {
    id,
    content: { ...FULL, ...content },
    status: 'draft',
    audience: null,
    dryRun: false,
    note: '',
    revision: 1,
    testedRevision: null,
    createdAt: '2026-12-16T08:00:00.000Z',
    updatedAt: '2026-12-16T08:00:00.000Z',
    startedAt: null,
    finishedAt: null,
    ...over,
  };
}

const ROOT = '/api/admin/emails';

interface Start {
  emails?: EmailListRow[];
  campaigns?: EmailCampaign[];
  audiences?: EmailsPayload['audiences'];
  dryRun?: boolean;
  quiet?: boolean;
  senderReady?: boolean;
  batchSize?: number;
}

export function fakeEmails(start: Start = {}) {
  const fake = {
    emails: start.emails ?? [],
    audiences: start.audiences ?? { all: 841, nonBuyers: 600 },
    dryRun: start.dryRun ?? false,
    quiet: start.quiet ?? false,
    senderReady: start.senderReady ?? true,
    batchSize: start.batchSize ?? 100,
    // What each started email reports.
    results: {} as Record<number, EmailResults>,
    // The emails with all they say, and which screen wrote each one last.
    campaigns: start.campaigns ?? [],
    editors: {} as Record<number, string>,
    // The text the server answers about a picture it does not take.
    pictureProblem: null as string | null,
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
        return answer(200, { emails: fake.emails, audiences: fake.audiences, dryRun: fake.dryRun, quiet: fake.quiet, senderReady: fake.senderReady, batchSize: fake.batchSize });
      }
      if (key === 'GET /attention') return answer(200, { stopped: fake.emails.some(({ status }) => status === 'paused') });
      if (key === 'POST /drafts') return fake.saveDraft(call);
      const one = /^(GET|DELETE) \/(\d+)$/.exec(key);
      if (one) return fake.touch(one[1], Number(one[2]));
      const resume = /^POST \/(\d+)\/resume$/.exec(key);
      if (resume) {
        const id = Number(resume[1]);
        fake.emails = fake.emails.map((row) => (row.id === id ? { ...row, status: 'sending', note: '' } : row));
        fake.campaigns = fake.campaigns.map((campaign) => (campaign.id === id ? { ...campaign, status: 'sending', note: '' } : campaign));
        return answer(200, { ok: true });
      }
      const act = /^POST \/(\d+)\/(test|send|stop|copy)$/.exec(key);
      if (act) return fake.act(act[2], Number(act[1]), call);
      return answer(404, { error: 'not found' });
    },
    saveDraft: ({ body }: Call): Response => {
      const field = (name: string) => String(body[name] ?? '');
      const id = field('id') === '' ? null : Number(field('id'));
      const revision = field('revision') === '' ? null : Number(field('revision'));
      const editor = field('editor');
      const image = body.image instanceof File ? body.image : null;
      const texts = Object.fromEntries(
        (['name', 'subject', 'preheader', 'headline', 'body', 'buttonLabel', 'buttonUrl'] as const).map((name) => [name, field(name)])
      );

      const found = id === null ? undefined : fake.campaigns.find((campaign) => campaign.id === id);
      if (id !== null && (!found || found.status !== 'draft' || (found.revision !== revision && fake.editors[id] !== editor))) {
        return answer(409, { error: CHANGED_TEXT });
      }
      // A first save that comes twice is one draft.
      const twin = id === null ? Object.entries(fake.editors).find(([, who]) => who === editor) : undefined;
      const saved = found ?? (twin && fake.campaigns.find((campaign) => campaign.id === Number(twin[0])));
      const stored = saved?.content.imageUrl ?? null;
      let imageUrl = field('keepImage') === '1' ? stored : null;
      let imageProblem: { field: 'imageUrl'; text: string } | undefined;
      if (image && fake.pictureProblem) {
        imageProblem = { field: 'imageUrl', text: fake.pictureProblem };
        imageUrl = stored;
      } else if (image) {
        imageUrl = `https://pictures.example/${image.name}`;
      }

      const next = saved?.id ?? Math.max(0, ...fake.campaigns.map((campaign) => campaign.id), ...fake.emails.map((row) => row.id)) + 1;
      const campaign = aCampaign(next, { revision: (saved?.revision ?? 0) + 1 }, { ...texts, imageUrl });
      fake.campaigns = [campaign, ...fake.campaigns.filter((other) => other.id !== next)];
      fake.editors[next] = editor;
      const row = anEmail(next, { status: 'draft', name: campaign.content.name, subject: campaign.content.subject, imageUrl, total: 0, handled: 0, sent: 0, bounced: 0, clicked: 0 });
      fake.emails = [row, ...fake.emails.filter((other) => other.id !== next)];
      return answer(200, { id: next, revision: campaign.revision, ...(imageProblem && { imageProblem }) });
    },
    act: (what: string, id: number, { body }: Call): Response => {
      const campaign = fake.campaigns.find((other) => other.id === id);
      if (!campaign) return answer(404, { error: 'המייל לא נמצא.' });
      const set = (over: Partial<EmailCampaign>) => {
        fake.campaigns = fake.campaigns.map((other) => (other.id === id ? { ...other, ...over } : other));
        fake.emails = fake.emails.map((row) => (row.id === id ? { ...row, status: over.status ?? row.status } : row));
      };
      if (what === 'test') {
        if (body.revision !== campaign.revision) return answer(409, { error: CHANGED_TEXT });
        set({ testedRevision: campaign.revision });
        return answer(200, { sentAt: '2026-12-16T10:42:00.000Z', tested: true });
      }
      if (what === 'send') {
        const count = body.audience === 'non_buyers' ? fake.audiences.nonBuyers : fake.audiences.all;
        if (body.confirmedCount !== count) return answer(409, { count });
        set({ status: 'sending', audience: body.audience as EmailCampaign['audience'], dryRun: body.dryRun === true });
        return answer(200, { ok: true });
      }
      if (what === 'stop') {
        set({ status: 'done' });
        return answer(200, { cancelled: 5 });
      }
      const copy = Math.max(0, ...fake.campaigns.map((other) => other.id)) + 1;
      fake.campaigns = [aCampaign(copy, {}, campaign.content), ...fake.campaigns];
      return answer(200, { id: copy });
    },
    touch: (method: string, id: number): Response => {
      const campaign = fake.campaigns.find((other) => other.id === id);
      if (!campaign) return answer(404, { error: 'המייל לא נמצא.' });
      if (method === 'GET') return answer(200, { email: campaign, results: fake.results[id] ?? null, problems: emailProblems(campaign.content) });
      if (campaign.status !== 'draft') return answer(409, { error: 'אפשר למחוק רק טיוטה.' });
      fake.campaigns = fake.campaigns.filter((other) => other.id !== id);
      fake.emails = fake.emails.filter((row) => row.id !== id);
      return new Response(null, { status: 204 });
    },
  };
  return fake;
}

export type FakeEmails = ReturnType<typeof fakeEmails>;
