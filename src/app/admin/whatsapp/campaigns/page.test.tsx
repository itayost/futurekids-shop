// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  ok: status < 300,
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
    settling: false,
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
  return answer(200, { campaigns: rows, dryRun: false, dailyCap: 200, quiet: false, capReached: false, ...extra });
}

let calls: Array<{ url: string; method: string; body: unknown }>;
let list: Answer | (() => Answer);
let messages: Answer;
let audience: Answer;
let post: Answer | (() => Promise<Answer>);
let patch: Answer;
let connection: Answer;

beforeEach(() => {
  nav.replace.mockReset();
  nav.query = '';
  calls = [];
  list = campaigns([]);
  messages = answer(200, { messages: [message()], refreshed: true, imagesEnabled: true } satisfies MessagesPayload);
  audience = answer(200, { count: 120 });
  post = answer(201, { id: 9 });
  patch = answer(200, { ok: true });
  connection = answer(200, { state: 'not-configured' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes('/connection')) return connection;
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

  it('says WhatsApp is not set up when the first load is answered with 503', async () => {
    list = answer(503, { error: 'הוואטסאפ עוד לא מוגדר באתר.' });
    render(<WhatsappCampaignsPage />);
    expect((await screen.findByRole('alert')).textContent).toBe('הוואטסאפ עוד לא מוגדר באתר.');
    expect(screen.queryByText('שגיאה בטעינת הקמפיינים')).toBeNull();
  });

  it('tells a campaign that waits for the daily cap', async () => {
    list = campaigns([campaign({ status: 'sending' })], { capReached: true });
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('הגענו למכסה היומית. השליחה תמשיך אוטומטית כשיתפנה מקום.')).toBeTruthy();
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

  it('keeps refreshing while a finished campaign is settling, so late failures show, then stops', async () => {
    await renderWithTimers([campaign({ status: 'done', settling: true })]);
    list = campaigns([
      campaign({ settling: true, counts: { waiting: 0, sent: 5, trial: 0, failed: 2, unknown: 0, skipped: 0 } }),
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(2);
    expect(screen.getByText('נכשלו').closest('div')!.textContent).toContain('2');

    list = campaigns([campaign({ settling: false })]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(3);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(listCalls().length).toBe(3);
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

  it('sends the typed count, the message and the mode the page showed', async () => {
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('12');
    expect(sendButton().disabled).toBe(true);
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0].url).toBe('/api/admin/whatsapp/campaigns');
    expect(posts()[0].body).toEqual({ messageId: 2, confirmedCount: 120, dryRun: false });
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
    expect(input().value).toBe('');
    expect(sendButton().disabled).toBe(true);
    expect(document.activeElement).toBe(input());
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

const UNCLEAR = 'לא ברור אם הקמפיין התחיל. כדאי לבדוק ברשימת הקמפיינים לפני ששולחים שוב.';

describe('admin WhatsApp campaigns page, fix round', () => {
  beforeEach(() => {
    nav.query = 'message=2';
  });

  async function typeAndSend(count = '120') {
    await screen.findByLabelText('מספר האנשים');
    type(count);
    fireEvent.click(sendButton());
  }

  it('does not focus the number on the first load', async () => {
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    expect(document.activeElement).not.toBe(input());
  });

  it('focuses the number again after the count changed', async () => {
    post = answer(409, { count: 121 });
    render(<WhatsappCampaignsPage />);
    await typeAndSend();
    await screen.findByText('ההודעה תישלח ל-121 אנשים. לאישור מקלידים 121.');
    expect(document.activeElement).toBe(input());
  });

  it('words a changed count correctly for one person and for nobody', async () => {
    post = answer(409, { count: 1 });
    render(<WhatsappCampaignsPage />);
    await typeAndSend();
    expect(await screen.findByText('הרשימה השתנתה בינתיים. עכשיו יש בה אדם אחד.')).toBeTruthy();
    expect(screen.queryByText(/יש בה 1 אנשים/)).toBeNull();
    cleanup();

    post = answer(409, { count: 0 });
    render(<WhatsappCampaignsPage />);
    await typeAndSend();
    expect(await screen.findByText('הרשימה השתנתה בינתיים. עכשיו אין בה למי לשלוח.')).toBeTruthy();
  });

  it('announces the changed count in a status element that was on the page before its text', async () => {
    post = answer(409, { count: 121 });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    const region = screen.getByTestId('start-notice');
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent).toBe('');
    type('120');
    fireEvent.click(sendButton());
    await screen.findByText('הרשימה השתנתה בינתיים. עכשיו יש בה 121 אנשים.');
    expect(screen.getByTestId('start-notice')).toBe(region);
    expect(region.textContent).toBe('הרשימה השתנתה בינתיים. עכשיו יש בה 121 אנשים.');
  });

  it('after the mode changed on the server, reloads the list, shows the new mode and clears the number', async () => {
    post = answer(409, { error: 'מצב השליחה באתר השתנה. רעננו את הדף, בדקו ונסו שוב.' });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    list = campaigns([], { dryRun: true });
    type('120');
    const before = listCalls().length;
    fireEvent.click(sendButton());
    expect(await screen.findByText('מצב השליחה באתר השתנה. רעננו את הדף, בדקו ונסו שוב.')).toBeTruthy();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(await screen.findByRole('button', { name: 'התחלת ניסיון' })).toBeTruthy();
    expect(input().value).toBe('');
    expect(document.activeElement).toBe(input());
  });

  it('shows the message title above the preview', async () => {
    render(<WhatsappCampaignsPage />);
    const heading = await screen.findByRole('heading', { level: 2, name: 'ספר חדש' });
    const preview = screen.getByTestId('message-preview');
    expect(heading.compareDocumentPosition(preview) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('clears the typed number after an unreadable 2xx and reloads the list', async () => {
    post = unreadable(200);
    render(<WhatsappCampaignsPage />);
    const before = listCalls().length;
    await typeAndSend();
    expect(await screen.findByText(UNCLEAR)).toBeTruthy();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(input().value).toBe('');
  });

  it('reloads the list and clears the number after a readable 5xx, with the server text', async () => {
    post = answer(500, { error: UNCLEAR });
    render(<WhatsappCampaignsPage />);
    const before = listCalls().length;
    await typeAndSend();
    expect(await screen.findByText(UNCLEAR)).toBeTruthy();
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
    expect(input().value).toBe('');
  });

  it('reloads the list after an unreadable 5xx', async () => {
    post = unreadable(503);
    render(<WhatsappCampaignsPage />);
    const before = listCalls().length;
    await typeAndSend();
    await screen.findByText(UNCLEAR);
    await waitFor(() => expect(listCalls().length).toBeGreaterThan(before));
  });

  it('keeps the form locked after a successful start, so the number cannot be sent again', async () => {
    render(<WhatsappCampaignsPage />);
    await typeAndSend();
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    const button = screen.getByRole('button', { name: 'שולחים...' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.submit(input().closest('form')!);
    expect(posts().length).toBe(1);
  });

  it('lets the ref guard alone stop a second send inside one batch of events', async () => {
    let finish: (a: Answer) => void = () => {};
    post = () => new Promise<Answer>((resolve) => (finish = resolve));
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    const form = input().closest('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(posts().length).toBe(1);
    await act(async () => finish(answer(201, { id: 9 })));
  });

  it('announces a started campaign above the list, and a started trial in its own words', async () => {
    const { rerender } = render(<WhatsappCampaignsPage />);
    const region = await screen.findByTestId('page-notice');
    expect(region.getAttribute('role')).toBe('status');
    await typeAndSend();
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    nav.query = '';
    rerender(<WhatsappCampaignsPage />);
    await waitFor(() => expect(region.textContent).toBe('הקמפיין התחיל.'));
    cleanup();
    nav.query = 'message=2';

    list = campaigns([], { dryRun: true });
    const second = render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(screen.getByRole('button', { name: 'התחלת ניסיון' }));
    await waitFor(() => expect(nav.replace).toHaveBeenCalledTimes(2));
    nav.query = '';
    second.rerender(<WhatsappCampaignsPage />);
    await waitFor(() => expect(screen.getByTestId('page-notice').textContent).toBe('הניסיון התחיל.'));
  });

  it('shows the open campaign text instead of the form, with the title and preview', async () => {
    list = campaigns([campaign({ messageId: 2, status: 'paused' })]);
    render(<WhatsappCampaignsPage />);
    expect(await screen.findAllByText('כבר יש קמפיין פתוח עם ההודעה הזאת.')).toBeTruthy();
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
    const start = within(screen.getByRole('region', { name: 'שליחה לרשימה' }));
    expect(start.getByRole('heading', { level: 2, name: 'ספר חדש' })).toBeTruthy();
    expect(start.getByTestId('message-preview')).toBeTruthy();
  });

  it('does not treat a finished campaign, another message or the other mode as open', async () => {
    list = campaigns(
      [
        campaign({ id: 1, messageId: 2, status: 'done' }),
        campaign({ id: 2, messageId: 3, status: 'sending' }),
        campaign({ id: 3, messageId: 2, status: 'sending', dryRun: true }),
      ],
      { dryRun: false },
    );
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByLabelText('מספר האנשים')).toBeTruthy();
  });

  it('shows the load error as an alert', async () => {
    nav.query = '';
    list = answer(500, {});
    render(<WhatsappCampaignsPage />);
    expect((await screen.findByText('שגיאה בטעינת הקמפיינים')).getAttribute('role')).toBe('alert');
  });

  it('shows the load error when the first answer cannot be read, instead of loading forever', async () => {
    nav.query = '';
    list = { ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } };
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('שגיאה בטעינת הקמפיינים')).toBeTruthy();
    expect(screen.queryByText('טוען...')).toBeNull();
  });
});

describe('admin WhatsApp campaigns page, moving between messages', () => {
  it('forgets the old message while the new one loads, even with equal counts', async () => {
    nav.query = 'message=2';
    messages = answer(200, {
      messages: [message({ id: 2, title: 'ראשונה' }), message({ id: 3, title: 'שנייה' })],
      refreshed: true,
      imagesEnabled: true,
    });
    const { rerender } = render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    expect(input().value).toBe('120');

    // The next message's count never arrives until released.
    let release: (a: Answer) => void = () => {};
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      url.includes('audience?messageId=3') ? new Promise<Answer>((resolve) => (release = resolve)) : base(url, init),
    );
    nav.query = 'message=3';
    rerender(<WhatsappCampaignsPage />);
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
    expect(screen.queryByText('ראשונה')).toBeNull();

    await act(async () => release(answer(200, { count: 120 })));
    expect(await screen.findByText('שנייה')).toBeTruthy();
    expect(input().value).toBe('');
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0].body).toMatchObject({ messageId: 3 });
  });
});

describe('admin WhatsApp campaigns page, a reload that fails', () => {
  const STALE = 'לא הצלחנו לעדכן את הרשימה, אז היא אולי לא מעודכנת. מנסים שוב.';

  async function renderSending() {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    list = campaigns([campaign({ status: 'sending' })]);
    render(<WhatsappCampaignsPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
  }

  it('shows an alert above the old list, keeps retrying every 15 seconds even when nothing is sending, and removes the line on success', async () => {
    await renderSending();
    list = answer(500, {});
    patch = answer(200, { ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'עצירה' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText(STALE).getAttribute('role')).toBe('alert');
    expect(screen.getByText('ספר חדש')).toBeTruthy();

    const failed = listCalls().length;
    list = campaigns([campaign({ status: 'paused' })]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(failed + 1);
    expect(screen.queryByText(STALE)).toBeNull();
    expect(screen.getByText('נעצר')).toBeTruthy();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(listCalls().length).toBe(failed + 1);
  });

  it('keeps retrying while it fails, with the line shown', async () => {
    await renderSending();
    list = answer(500, {});
    fireEvent.click(screen.getByRole('button', { name: 'עצירה' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const failed = listCalls().length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    expect(listCalls().length).toBe(failed + 2);
    expect(screen.getByText(STALE)).toBeTruthy();
  });

  it('stays silent when only a 15-second poll fails', async () => {
    await renderSending();
    list = answer(500, {});
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.queryByText(STALE)).toBeNull();
    expect(screen.getByText('ספר חדש')).toBeTruthy();
  });
});

describe('admin WhatsApp campaigns page, several actions and queued reloads', () => {
  it('keeps both cards disabled while their pauses run, and frees each one after its reload', async () => {
    list = campaigns([campaign({ id: 1, status: 'sending' }), campaign({ id: 2, title: 'שני', status: 'sending' })]);
    const releases: Array<(a: Answer) => void> = [];
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.method === 'PATCH' ? new Promise<Answer>((resolve) => releases.push(resolve)) : base(url, init),
    );
    render(<WhatsappCampaignsPage />);
    const buttons = await screen.findAllByRole('button', { name: 'עצירה' });
    fireEvent.click(buttons[0]);
    fireEvent.click(buttons[1]);
    await waitFor(() => expect(releases.length).toBe(2));
    const disabled = () => screen.getAllByRole('button', { name: 'עצירה' }).map((b) => (b as HTMLButtonElement).disabled);
    expect(disabled()).toEqual([true, true]);

    await act(async () => releases[0](answer(200, { ok: true })));
    await waitFor(() => expect(disabled()).toEqual([false, true]));
    await act(async () => releases[1](answer(200, { ok: true })));
    await waitFor(() => expect(disabled()).toEqual([false, false]));
  });

  it('holds a card disabled until the reload that follows its change has finished', async () => {
    list = campaigns([campaign({ status: 'sending' })]);
    render(<WhatsappCampaignsPage />);
    const button = await screen.findByRole('button', { name: 'עצירה' });
    let release: (a: Answer) => void = () => {};
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (!init?.method && url.endsWith('/api/admin/whatsapp/campaigns')) {
        calls.push({ url, method: 'GET', body: undefined });
        return new Promise<Answer>((resolve) => (release = resolve));
      }
      return base(url, init);
    });
    fireEvent.click(button);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    await waitFor(() => expect(listCalls().length).toBe(2));
    expect((screen.getByRole('button', { name: 'עצירה' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => release(campaigns([campaign({ status: 'paused' })])));
    await screen.findByRole('button', { name: 'המשך' });
    expect((screen.getByRole('button', { name: 'המשך' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('runs one more load after a running one when a change was made meanwhile', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    list = campaigns([campaign({ status: 'sending' })]);
    render(<WhatsappCampaignsPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    // A poll starts and hangs; the pause answers while it is still running.
    const releases: Array<(a: Answer) => void> = [];
    const base = globalThis.fetch as unknown as (url: string, init?: RequestInit) => Promise<Answer>;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (!init?.method && url.endsWith('/api/admin/whatsapp/campaigns')) {
        calls.push({ url, method: 'GET', body: undefined });
        return new Promise<Answer>((resolve) => releases.push(resolve));
      }
      return base(url, init);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(releases.length).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: 'עצירה' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(releases.length).toBe(1);
    await act(async () => releases[0](campaigns([campaign({ status: 'sending' })])));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(releases.length).toBe(2);
    await act(async () => releases[1](campaigns([campaign({ status: 'paused' })])));
    expect(screen.getByText('נעצר')).toBeTruthy();
  });
});

describe('admin WhatsApp campaigns page, fix round 2', () => {
  const CONNECTED = { state: 'connected', dryRun: true, account: { displayPhoneNumber: '+972 50', status: 'CONNECTED', qualityRating: 'GREEN', dailyLimit: 250 } };
  const TRIAL_LINE = 'מצב ניסיון: לא נשלחות הודעות ללקוחות';

  beforeEach(() => {
    nav.query = 'message=2';
  });

  it('shows one mode, real, when the strip still says trial: strip, form line and button agree', async () => {
    connection = answer(200, CONNECTED);
    list = campaigns([], { dryRun: false });
    render(<WhatsappCampaignsPage />);
    expect(await screen.findByText('שליחה אמיתית: ההודעה תגיע ללקוחות.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'שליחה' })).toBeTruthy();
    await screen.findByText(/המספר מחובר/);
    expect(screen.queryByText(TRIAL_LINE)).toBeNull();
    expect(screen.queryByText(/מצב ניסיון/)).toBeNull();
  });

  it('shows one mode, trial, when the strip still says real: strip, form line and button agree', async () => {
    connection = answer(200, { ...CONNECTED, dryRun: false });
    list = campaigns([], { dryRun: true });
    render(<WhatsappCampaignsPage />);
    await screen.findByText(/המספר מחובר/);
    expect(await screen.findByText(TRIAL_LINE)).toBeTruthy();
    expect(screen.getByText('מצב ניסיון: ההודעה לא תישלח ללקוחות.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'התחלת ניסיון' })).toBeTruthy();
    expect(screen.queryByText(/שליחה אמיתית/)).toBeNull();
  });

  it('hides the started notice once another message is opened', async () => {
    const { rerender } = render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(nav.replace).toHaveBeenCalled());
    nav.query = '';
    rerender(<WhatsappCampaignsPage />);
    await waitFor(() => expect(screen.getByTestId('page-notice').textContent).toBe('הקמפיין התחיל.'));
    nav.query = 'message=2';
    rerender(<WhatsappCampaignsPage />);
    expect(screen.getByTestId('page-notice').textContent).toBe('');
  });

  it('a page in dry run posts dryRun true', async () => {
    list = campaigns([], { dryRun: true });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(screen.getByRole('button', { name: 'התחלת ניסיון' }));
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0].body).toEqual({ messageId: 2, confirmedCount: 120, dryRun: true });
  });

  it('a page in real mode posts dryRun false', async () => {
    list = campaigns([], { dryRun: false });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    type('120');
    fireEvent.click(sendButton());
    await waitFor(() => expect(posts().length).toBe(1));
    expect(posts()[0].body).toEqual({ messageId: 2, confirmedCount: 120, dryRun: false });
  });

  it('retries an old list every 15 seconds also when no campaign is sending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    nav.query = '';
    list = campaigns([campaign({ status: 'paused' })]);
    render(<WhatsappCampaignsPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    list = answer(500, {});
    fireEvent.click(screen.getByRole('button', { name: 'המשך' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByText('לא הצלחנו לעדכן את הרשימה, אז היא אולי לא מעודכנת. מנסים שוב.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'המשך' })).toBeTruthy();
    const failed = listCalls().length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(listCalls().length).toBe(failed + 1);
  });

  it('does not take the focus when the form comes back by itself after an open campaign ended', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    // Another message is sending, so the list refreshes by itself.
    const other = campaign({ id: 8, messageId: 3, status: 'sending' });
    list = campaigns([other]);
    post = answer(409, { count: 121 });
    render(<WhatsappCampaignsPage />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    type('120');
    fireEvent.click(sendButton());
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.activeElement).toBe(input());
    input().blur();

    list = campaigns([other, campaign({ id: 9, messageId: 2, status: 'sending' })]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
    list = campaigns([other]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(input()).toBeTruthy();
    expect(document.activeElement).not.toBe(input());
  });

  it('hides the form and keeps the server text when the message is not approved any more', async () => {
    const text = 'ההודעה לא מאושרת כרגע ב-Meta, אז אי אפשר לשלוח אותה.';
    post = answer(409, { error: text });
    render(<WhatsappCampaignsPage />);
    await screen.findByLabelText('מספר האנשים');
    messages = answer(200, { messages: [message({ status: 'rejected' })], refreshed: true, imagesEnabled: true });
    type('120');
    fireEvent.click(sendButton());
    expect(await screen.findByText('אפשר לשלוח רק הודעה ש-Meta אישרה.')).toBeTruthy();
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
  });
});
