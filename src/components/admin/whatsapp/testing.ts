import { attention } from '@/lib/admin/whatsapp';
import type { RemindersPayload } from '@/lib/cart-sequence/admin-types';
import type { DraftProblem } from '@/lib/wa-marketing/compose';
import {
  isOpenDraft,
  type CampaignRow,
  type CampaignsPayload,
  type ConnectionPayload,
  type MarketingMessage,
} from '@/lib/wa-marketing/types';
import { answer, type Call } from '../testing';

// Test helpers only: one message, one send, and a stand-in for the WhatsApp
// part of the admin API.

export function aMessage(id: number, over: Partial<MarketingMessage> = {}): MarketingMessage {
  return {
    id,
    name: `wa_${id}`,
    title: 'ספר החידות',
    body: 'היי «שם פרטי», יש ספר חדש\nרוצה להציץ?',
    imageUrl: null,
    button: { label: 'להציץ בספר', url: 'https://www.kidcode.org.il/riddles' },
    status: 'approved',
    statusNote: '',
    fixesId: null,
    revision: 1,
    createdAt: '2026-12-13T08:00:00.000Z',
    updatedAt: '2026-12-14T08:20:00.000Z',
    ...over,
  };
}

type SendOver = Partial<Omit<CampaignRow, 'counts'>> & { counts?: Partial<CampaignRow['counts']> };

export function aSend(id: number, messageId: number, { counts, ...over }: SendOver = {}): CampaignRow {
  const isDone = over.status === 'done';
  return {
    id,
    messageId,
    title: 'ספר החידות',
    status: 'sending',
    dryRun: false,
    note: '',
    createdAt: '2026-12-14T10:00:00.000Z',
    finishedAt: isDone ? '2026-12-14T10:06:00.000Z' : null,
    settling: false,
    ...over,
    counts: { waiting: 0, sent: 0, trial: 0, failed: 0, unknown: 0, skipped: 0, cancelled: 0, ...counts },
  };
}

const ROOT = '/api/admin/whatsapp';

const CONNECTED: ConnectionPayload = {
  state: 'connected',
  dryRun: false,
  account: { displayPhoneNumber: '+972 50-000-0012', status: 'CONNECTED', qualityRating: 'GREEN', dailyLimit: 250 },
};

interface Start {
  messages?: MarketingMessage[];
  campaigns?: CampaignRow[];
  server?: Partial<Omit<CampaignsPayload, 'campaigns'>>;
  reminders?: Partial<RemindersPayload>;
  connection?: ConnectionPayload;
}

export function fakeWhatsapp(start: Start = {}) {
  const fake = {
    isSetUp: true,
    messages: start.messages ?? [],
    campaigns: start.campaigns ?? [],
    server: {
      dryRun: false,
      dailyCap: 200,
      capLeft: 200,
      sendsPerMinute: 30,
      listSize: 128,
      quiet: false,
      ...start.server,
    },
    refreshed: true,
    imagesEnabled: true,
    connection: start.connection ?? CONNECTED,
    reminders: {
      mode: 'on',
      stats: { started: 9, sent: 6, recovered: 2 },
      sequences: [],
      ...start.reminders,
    } as RemindersPayload,
    // How many people would get a message now.
    audience: start.server?.listSize ?? 128,
    // What the next request of this kind answers, instead of working.
    next: {} as Record<string, { status: number; body: unknown } | 'network'>,
    problems: [] as DraftProblem[],
    handle: (call: Call, url: URL): Response => {
      const key = `${call.method} ${call.path.slice(ROOT.length)}`;
      const planned = fake.next[key];
      if (planned) {
        delete fake.next[key];
        if (planned === 'network') throw new TypeError('Failed to fetch');
        return answer(planned.status, planned.body);
      }
      return route(key, call, url);
    },
  };

  const state = () => ({ messages: fake.messages, campaigns: fake.campaigns, dryRun: fake.server.dryRun });
  const change = (id: number, over: Partial<MarketingMessage>) => {
    fake.messages = fake.messages.map((message) => (message.id === id ? { ...message, ...over } : message));
  };
  const newId = () => Math.max(0, ...fake.messages.map(({ id }) => id), ...fake.campaigns.map(({ id }) => id)) + 1;

  // Which screen saved a draft last.
  const editors = new Map<number, string>();

  const saveDraft = ({ body }: Call) => {
    const editor = String(body.editor);
    const ownId = [...editors.keys()].find((saved) => editors.get(saved) === editor);
    const id = Number(body.id) || ownId || newId();
    const known = fake.messages.find((message) => message.id === id);
    const isSeen = known && (known.revision === Number(body.revision) || editors.get(id) === editor);
    if ((body.id || known) && !(known && isOpenDraft(known) && isSeen)) return answer(409, { error: 'notADraft' });
    const from = fake.messages.find((message) => message.id === Number(body.imageFrom));
    const imageUrl = body.image instanceof File ? 'https://pictures.example/new.png' : (from?.imageUrl ?? null);
    if (body.imageFrom && !imageUrl) {
      return answer(400, { problems: [{ field: 'image', text: 'התמונה כבר לא שמורה. אפשר לבחור אותה שוב.' }] });
    }
    editors.set(id, editor);
    const revision = (known?.revision ?? 0) + 1;
    const { buttonLabel: label, buttonUrl: link } = body as Record<string, string>;
    const draft = aMessage(id, {
      title: String(body.title),
      body: String(body.body),
      button: label || link ? { label, url: link } : null,
      imageUrl,
      status: 'draft',
      fixesId: Number(body.fixesId) || known?.fixesId || null,
      revision,
      updatedAt: new Date().toISOString(),
    });
    fake.messages = known ? fake.messages.map((message) => (message.id === id ? draft : message)) : [draft, ...fake.messages];
    return answer(200, { id, revision, imageUrl });
  };

  const submit = ({ body }: Call) => {
    const problems = fake.problems;
    if (problems.length > 0) return answer(400, { problems });
    const draft = fake.messages.find((message) => message.id === Number(body.draftId));
    if (!draft || !isOpenDraft(draft) || draft.revision !== body.revision) return answer(409, { error: 'notADraft' });
    change(Number(body.draftId), { status: 'pending', updatedAt: new Date().toISOString() });
    return answer(200, { ok: true });
  };

  const startSend = ({ body }: Call) => {
    if (body.confirmedCount !== fake.audience) return answer(409, { count: fake.audience });
    const id = newId();
    const send = aSend(id, Number(body.messageId), {
      dryRun: fake.server.dryRun,
      createdAt: new Date().toISOString(),
      counts: { waiting: fake.audience },
    });
    fake.campaigns = [send, ...fake.campaigns];
    return answer(201, { id });
  };

  const changeSend = (id: number, action: unknown) => {
    const update = (send: CampaignRow): CampaignRow => {
      if (action === 'pause') return { ...send, status: 'paused', note: 'נעצר ידנית.' };
      if (action === 'resume') return { ...send, status: 'sending', note: '' };
      const counts = { ...send.counts, waiting: 0, cancelled: send.counts.waiting };
      return { ...send, status: 'done', note: '', finishedAt: new Date().toISOString(), counts };
    };
    fake.campaigns = fake.campaigns.map((send) => (send.id === id ? update(send) : send));
    return answer(200, { ok: true });
  };

  const route = (key: string, call: Call, url: URL): Response => {
    if (key === 'GET /attention') return answer(200, fake.isSetUp ? attention(state()) : { waiting: 0, stopped: false });
    if (key === 'GET /connection') return answer(200, fake.isSetUp ? fake.connection : { state: 'not-configured' });
    if (key === 'GET /reminders') return answer(200, fake.reminders);
    if (key === 'GET /messages') {
      return answer(200, { messages: fake.messages, refreshed: fake.refreshed, imagesEnabled: fake.imagesEnabled });
    }
    if (!fake.isSetUp) return answer(503, { error: 'not set up' });
    if (key === 'GET /campaigns') return answer(200, { campaigns: fake.campaigns, ...fake.server });
    if (key === 'GET /campaigns/audience') {
      return url.searchParams.has('messageId') ? answer(200, { count: fake.audience }) : answer(400);
    }
    if (key === 'PUT /messages/drafts') return saveDraft(call);
    if (key === 'POST /messages') return submit(call);
    if (key === 'POST /campaigns') return startSend(call);

    const [, kind, id, rest] = call.path.slice(ROOT.length).split('/');
    if (kind === 'campaigns') return changeSend(Number(id), call.body.action);
    if (rest === 'test') return answer(200, { sent: !fake.server.dryRun });
    fake.messages = fake.messages.filter((message) => message.id !== Number(id));
    return answer(200, { ok: true });
  };

  return fake;
}

export type FakeWhatsapp = ReturnType<typeof fakeWhatsapp>;
