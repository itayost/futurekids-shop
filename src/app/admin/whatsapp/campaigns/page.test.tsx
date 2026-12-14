// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignRow, CampaignsPayload, MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';
import WhatsappCampaignsPage from './page';

const nav = vi.hoisted(() => ({ replace: vi.fn(), query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

interface Answer {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

const answer = (status: number, body: unknown): Answer => ({ ok: status < 300, status, json: async () => body });
const unreadable = (status: number): Answer => ({
  ok: false,
  status,
  json: async () => {
    throw new SyntaxError('Unexpected token');
  },
});

function campaign(overrides: Partial<CampaignRow> = {}): CampaignRow {
  return {
    id: 4,
    messageId: 2,
    title: 'ספר חדש',
    status: 'done',
    dryRun: false,
    note: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    counts: { waiting: 0, sent: 7, trial: 0, failed: 0, unknown: 0, skipped: 0 },
    ...overrides,
  };
}

function message(overrides: Partial<MarketingMessage> = {}): MarketingMessage {
  return {
    id: 2,
    name: 'wa_1',
    title: 'ספר חדש',
    body: 'היי «שם פרטי», יש ספר חדש',
    imageUrl: null,
    button: null,
    status: 'approved',
    statusNote: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function campaigns(rows: CampaignRow[], extra: Partial<CampaignsPayload> = {}): Answer {
  return answer(200, { campaigns: rows, dryRun: false, dailyCap: 200, quiet: false, ...extra });
}

let calls: Array<{ url: string; method: string; body: unknown }>;
let list: Answer | (() => Answer);
let messages: Answer;
let audience: Answer;
let post: Answer | (() => Promise<Answer>);
let patch: Answer;

beforeEach(() => {
  nav.replace.mockReset();
  nav.query = '';
  calls = [];
  list = campaigns([]);
  messages = answer(200, { messages: [message()], refreshed: true, imagesEnabled: true } satisfies MessagesPayload);
  audience = answer(200, { count: 120 });
  post = answer(201, { id: 9 });
  patch = answer(200, { ok: true });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/connection')) return answer(200, { state: 'not-configured' });
      if (url.includes('/campaigns/audience')) return audience;
      if (url.includes('/whatsapp/messages')) return messages;
      if (method === 'POST') return typeof post === 'function' ? post() : post;
      if (method === 'PATCH') return patch;
      return typeof list === 'function' ? list() : list;
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const posts = () => calls.filter((c) => c.method === 'POST');
const listCalls = () => calls.filter((c) => c.method === 'GET' && c.url.endsWith('/api/admin/whatsapp/campaigns'));
const input = () => screen.getByLabelText('מספר האנשים') as HTMLInputElement;
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const sendButton = () => screen.getByRole('button', { name: 'שליחה' }) as HTMLButtonElement;

describe('admin WhatsApp campaigns page, the list', () => {
  it('marks its tab as open and links to the messages page for a new send', async () => {
    render(<WhatsappCampaignsPage />);
    expect(screen.getByText('קמפיינים', { selector: 'a' }).getAttribute('aria-current')).toBe('page');
    const link = await screen.findByText('לשליחה חדשה בוחרים הודעה מאושרת');
    expect(link.closest('a')!.getAttribute('href')).toBe('/admin/whatsapp/messages');
  });

  it('says so when nobody has been sent anything yet', async () => {
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('עוד לא נשלחו קמפיינים.')).toBeTruthy();
  });

  it('lists the campaigns with their title and status', async () => {
    list = campaigns([campaign({ id: 1 }), campaign({ id: 2, title: 'שני', status: 'paused', note: 'נעצר ידנית.' })]);
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('שני')).toBeTruthy();
    expect(screen.getByText('הסתיים')).toBeTruthy();
    expect(screen.getByText('נעצר')).toBeTruthy();
  });

  it('shows the login hint on 401 and an error on failure', async () => {
    list = answer(401, {});
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('יש להתחבר דרך עמוד האדמין')).toBeTruthy();
    cleanup();
    list = answer(500, {});
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('שגיאה בטעינת הקמפיינים')).toBeTruthy();
  });

  it('pauses a sending campaign, and reloads the list', async () => {
    list = campaigns([campaign({ status: 'sending', counts: { waiting: 3, sent: 1, trial: 0, failed: 0, unknown: 0, skipped: 0 } })]);
    render(<WhatsappCampaignsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'עצירה' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    const patched = calls.find((c) => c.method === 'PATCH')!;
    expect(patched.url).toBe('/api/admin/whatsapp/campaigns/4');
    expect(patched.body).toEqual({ action: 'pause' });
    await waitFor(() => expect(listCalls().length).toBe(2));
  });

  it('tells a pause that came too late, and reloads the list', async () => {
    list = campaigns([campaign({ status: 'sending' })]);
    patch = answer(409, { error: 'מצב הקמפיין השתנה בינתיים. הרשימה עודכנה.' });
    render(<WhatsappCampaignsPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'עצירה' }));
    expect(await screen.findByText('מצב הקמפיין השתנה בינתיים. הרשימה עודכנה.')).toBeTruthy();
    await waitFor(() => expect(listCalls().length).toBe(2));
  });

  it('disables only the busy card while a pause is running', async () => {
    list = campaigns([campaign({ id: 1, status: 'sending' }), campaign({ id: 2, title: 'שני', status: 'sending' })]);
    let release: (a: Answer) => void = () => {};
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? new Promise<Answer>((resolve) => (release = resolve)) : base(url, init),
    );
    render(<WhatsappCampaignsPage />);
    const buttons = await screen.findAllByRole('button', { name: 'עצירה' });
    fireEvent.click(buttons[0]);
    await waitFor(() => expect((screen.getAllByRole('button', { name: 'עצירה' })[0] as HTMLButtonElement).disabled).toBe(true));
    expect((screen.getAllByRole('button', { name: 'עצירה' })[1] as HTMLButtonElement).disabled).toBe(false);
    await act(async () => release(answer(200, { ok: true })));
  });
});

describe('admin WhatsApp campaigns page, polling', () => {
  async function renderWithTimers(rows: CampaignRow[]) {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    list = campaigns(rows);
    render(<WhatsappCampaignsPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it('refreshes every 15 seconds while a campaign is sending', async () => {
    await renderWithTimers([campaign({ status: 'sending' })]);
    expect(listCalls().length).toBe(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(3);
  });

  it('does not refresh when no campaign is sending, and stops once the last one ends', async () => {
    await renderWithTimers([campaign({ status: 'paused' }), campaign({ id: 5, status: 'done' })]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(listCalls().length).toBe(1);
    cleanup();

    calls = [];
    await renderWithTimers([campaign({ status: 'sending' })]);
    list = campaigns([campaign({ status: 'done' })]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(listCalls().length).toBe(2);
  });

  it('keeps the last list when a refresh fails', async () => {
    await renderWithTimers([campaign({ status: 'sending', title: 'נשאר' })]);
    list = answer(500, {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(2);
    expect(screen.getByText('נשאר')).toBeTruthy();
    expect(screen.queryByText('שגיאה בטעינת הקמפיינים')).toBeNull();
  });

  it('does not start a refresh while the last one is still running', async () => {
    await renderWithTimers([campaign({ status: 'sending' })]);
    let release: (a: Answer) => void = () => {};
    list = () => undefined as unknown as Answer;
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/admin/whatsapp/campaigns') && !init?.method) {
        calls.push({ url, method: 'GET', body: undefined });
        return new Promise<Answer>((resolve) => (release = resolve));
      }
      return base(url, init);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    const afterFirst = listCalls().length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(45_000);
    });
    expect(listCalls().length).toBe(afterFirst);
    await act(async () => release(campaigns([campaign({ status: 'sending' })])));
  });

  it('clears the timer on unmount', async () => {
    await renderWithTimers([campaign({ status: 'sending' })]);
    cleanup();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(listCalls().length).toBe(1);
  });
});

describe('admin WhatsApp campaigns page, a new send', () => {
  beforeEach(() => {
    nav.query = 'message=2';
  });

  it('shows the preview beside the confirmation, with the count from the server', async () => {
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('ההודעה תישלח ל-120 אנשים. לאישור מקלידים 120.')).toBeTruthy();
    expect(screen.getByTestId('message-preview')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('/campaigns/audience?messageId=2'))).toBe(true);
  });

  it('refuses a message that is not approved, with a link back', async () => {
    messages = answer(200, { messages: [message({ status: 'pending' })], refreshed: true, imagesEnabled: true });
    render(<WhatsappCampaignsPage />);
    const text = await screen.findByText('אפשר לשלוח רק הודעה ש-Meta אישרה.');
    expect(text).toBeTruthy();
    expect(screen.getByText('חזרה להודעות').closest('a')!.getAttribute('href')).toBe('/admin/whatsapp/messages');
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
  });

  it('refuses a message that is not on the list, and one with a bad id', async () => {
    nav.query = 'message=77';
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('אפשר לשלוח רק הודעה ש-Meta אישרה.')).toBeTruthy();
    cleanup();
    nav.query = 'message=abc';
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('אפשר לשלוח רק הודעה ש-Meta אישרה.')).toBeTruthy();
  });

  it('sends the typed count and the message, and nothing about dry run', async () => {
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('12');
    expect(sendButton().disabled).toBe(true);
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0].url).toBe('/api/admin/whatsapp/campaigns');
    expect(posts()[0].body).toEqual({ messageId: 2, confirmedCount: 120 });
  });

  it('on success removes the message from the address and reloads the list', async () => {
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith('/admin/whatsapp/campaigns'));
    await waitFor(() => expect(listCalls().length).toBeGreaterThanOrEqual(2));
  });

  it('a double click sends once', async () => {
    let finish: (a: Answer) => void = () => {};
    post = () => new Promise<Answer>((resolve) => (finish = resolve));
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    const button = sendButton();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(input().closest('form')!);
    expect(posts().length).toBe(1);
    expect(screen.getByRole('button', { name: 'שולחים...' })).toBeTruthy();
    await act(async () => finish(answer(201, { id: 9 })));
    expect(posts().length).toBe(1);
  });

  it('a changed count shows the new number and asks to type it again', async () => {
    post = answer(409, { count: 121 });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    expect(await screen.findByText('הרשימה השתנתה בינתיים. עכשיו יש בה 121 אנשים.')).toBeTruthy();
    expect(screen.getByText('ההודעה תישלח ל-121 אנשים. לאישור מקלידים 121.')).toBeTruthy();
    expect(input().value).toBe('');
    expect(sendButton().disabled).toBe(true);
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('a changed count of zero shows the empty explanation', async () => {
    post = answer(409, { count: 0 });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    expect(await screen.findByText('כל מי שברשימה כבר קיבל את ההודעה הזאת, או שהרשימה ריקה.')).toBeTruthy();
  });

  it('shows the server text for a message Meta withdrew, a duplicate, and a Meta outage', async () => {
    for (const [status, text] of [
      [409, 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.'],
      [409, 'כבר יש קמפיין פתוח עם ההודעה הזאת.'],
      [502, 'לא הצלחנו לבדוק מול Meta שההודעה עדיין מאושרת. נסו שוב בעוד כמה דקות.'],
    ] as const) {
      post = answer(status, { error: text });
      render(<WhatsappCampaignsPage />);
      await screen.findByLabelText('מספר האנשים');
      type('120');
      fireEvent.click(sendButton());
      expect(await screen.findByText(text)).toBeTruthy();
      expect(nav.replace).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it('after a network drop says it is not clear whether it started, and reloads the list', async () => {
    post = () => Promise.reject(new TypeError('network'));
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    const before = listCalls().length;
    fireEvent.click(sendButton());
    expect(await screen.findByText('לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.')).toBeTruthy();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
  });

  it('an unreadable answer of 500 or more says the same, and another unreadable answer a plain error', async () => {
    post = unreadable(504);
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    expect(await screen.findByText('לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.')).toBeTruthy();
    cleanup();

    post = unreadable(400);
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    expect(await screen.findByText('שגיאה בהתחלת הקמפיין. נסו שוב.')).toBeTruthy();
  });

  it('lets the person try again after an error', async () => {
    post = answer(400, { error: 'הבקשה לא תקינה. רעננו את הדף ונסו שוב.' });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    await screen.findByText('הבקשה לא תקינה. רעננו את הדף ונסו שוב.');
    expect(sendButton().disabled).toBe(false);
  });

  it('shows dry run from the server and names the button for it', async () => {
    list = campaigns([], { dryRun: true });
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('מצב ניסיון: ההודעה לא תישלח ללקוחות.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'התחלת ניסיון' })).toBeTruthy();
  });

  it('shows how many days it takes above the daily cap, from the server', async () => {
    audience = answer(200, { count: 450 });
    list = campaigns([], { dailyCap: 150 });
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('נשלחות עד 150 הודעות ביממה, אז זה ייקח כ-3 ימים.')).toBeTruthy();
  });

  it('shows an error when the count cannot be read', async () => {
    audience = answer(500, { error: 'שגיאה בספירת הרשימה' });
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('שגיאה בספירת הרשימה')).toBeTruthy();
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
  });

  it('does not render the message text as HTML', async () => {
    const body = '<img src=x onerror=alert(1)>';
    messages = answer(200, { messages: [message({ body })], refreshed: true, imagesEnabled: true });
    const { container } = render(<WhatsappCampaignsPage />);
    await screen.findByText(body);
    expect(container.querySelector('img')).toBeNull();
  });
});
