// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toMetaBody } from '@/lib/wa-marketing/compose';
import type { MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';
import NewMessagePage from './page';

const nav = vi.hoisted(() => ({ push: vi.fn(), query: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: nav.push }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

interface Answer {
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}

function message(overrides: Partial<MarketingMessage>): MarketingMessage {
  return {
    id: 5,
    name: 'wa_20261214_abc123',
    title: 'ספר חדש',
    body: 'היי «שם פרטי», יש ספר חדש',
    imageUrl: null,
    button: { label: 'לצפייה', url: 'https://example.test/book' },
    status: 'draft',
    statusNote: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

let list: Answer;
let post: Answer;
let posts: FormData[];

function listOf(messages: MarketingMessage[], imagesEnabled = true): Answer {
  const payload: MessagesPayload = { messages, refreshed: true, imagesEnabled };
  return { ok: true, status: 200, json: async () => payload };
}

beforeEach(() => {
  nav.push.mockReset();
  nav.query = '';
  posts = [];
  list = listOf([]);
  post = { ok: true, status: 201, json: async () => ({ id: 9 }) };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('/connection')) return { ok: true, status: 200, json: async () => ({ state: 'not-configured' }) };
      if (init?.method === 'POST') {
        posts.push(init.body as FormData);
        return post;
      }
      return list;
    }),
  );
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const title = () => screen.getByLabelText('שם ההודעה') as HTMLInputElement;
const body = () => screen.getByLabelText('נוסח ההודעה') as HTMLTextAreaElement;
const label = () => screen.getByLabelText('כיתוב על הכפתור') as HTMLInputElement;
const url = () => screen.getByLabelText('קישור של הכפתור') as HTMLInputElement;
const preview = () => screen.getByTestId('message-preview');
const send = () => screen.getByRole('button', { name: /שליחה לאישור של Meta|שולחים/ }) as HTMLButtonElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

async function ready() {
  render(<NewMessagePage />);
  await screen.findByLabelText('שם ההודעה');
  await waitFor(() => expect(screen.queryByText('טוען...')).toBeNull());
}

function fillValid() {
  type(title(), 'ספר חדש');
  type(body(), 'היי, יש ספר חדש בחנות');
}

describe('admin WhatsApp message editor', () => {
  it('puts the name where the cursor is and shows an example in the preview', async () => {
    await ready();
    type(body(), 'היי , יש ספר חדש');
    body().setSelectionRange(4, 4);
    fireEvent.click(screen.getByRole('button', { name: 'הוסף שם פרטי' }));
    expect(body().value).toBe('היי «שם פרטי», יש ספר חדש');
    expect(preview().textContent).toContain('היי דנה, יש ספר חדש');
    expect((screen.getByRole('button', { name: 'הוסף שם פרטי' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows a problem only for a field that was touched, or after pressing send', async () => {
    await ready();
    expect(screen.queryByText('צריך שם להודעה. הוא מופיע רק כאן, לא ללקוחות.')).toBeNull();

    fireEvent.blur(title());
    const problem = screen.getByText('צריך שם להודעה. הוא מופיע רק כאן, לא ללקוחות.');
    expect(title().getAttribute('aria-invalid')).toBe('true');
    expect(title().getAttribute('aria-describedby')).toBe(problem.parentElement?.id);
    expect(screen.queryByText('צריך לכתוב את ההודעה.')).toBeNull();

    fireEvent.click(send());
    expect(screen.getByText('צריך לכתוב את ההודעה.')).toBeTruthy();
    expect(body().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(title());
    expect(posts.length).toBe(0);
  });

  it('moves focus to the first broken field below the title', async () => {
    await ready();
    type(title(), 'ספר חדש');
    type(label(), 'לצפייה');
    fireEvent.click(send());
    expect(document.activeElement).toBe(body());
    type(body(), 'היי');
    fireEvent.click(send());
    expect(screen.getByText('לכפתור צריך גם כיתוב וגם קישור.')).toBeTruthy();
    expect(document.activeElement).toBe(label());
    expect(posts.length).toBe(0);
  });

  it('sends once on a double click, and returns to the list on success', async () => {
    await ready();
    fillValid();
    type(label(), 'לצפייה');
    type(url(), 'https://example.test/book');
    fireEvent.click(send());
    fireEvent.click(send());

    await waitFor(() => expect(nav.push).toHaveBeenCalledWith('/admin/whatsapp/messages'));
    expect(posts.length).toBe(1);
    expect(posts[0].get('title')).toBe('ספר חדש');
    expect(posts[0].get('body')).toBe('היי, יש ספר חדש בחנות');
    expect(posts[0].get('buttonLabel')).toBe('לצפייה');
    expect(posts[0].get('buttonUrl')).toBe('https://example.test/book');
    expect(posts[0].get('replacesId')).toBe('');
  });

  it('shows שולחים... while the request runs', async () => {
    await ready();
    fillValid();
    fireEvent.click(send());
    expect(send().textContent).toBe('שולחים...');
    expect(send().disabled).toBe(true);
    await waitFor(() => expect(nav.push).toHaveBeenCalled());
  });

  it('keeps everything typed and shows the reason when Meta refuses', async () => {
    post = { ok: false, status: 502, json: async () => ({ metaError: 'Template is invalid' }) };
    await ready();
    fillValid();
    fireEvent.click(send());

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Template is invalid');
    expect(alert.getAttribute('dir')).toBe('auto');
    expect(nav.push).not.toHaveBeenCalled();
    expect(title().value).toBe('ספר חדש');
    expect(body().value).toBe('היי, יש ספר חדש בחנות');
    expect(send().disabled).toBe(false);
  });

  it('shows problems from the server under their own field', async () => {
    post = {
      ok: false,
      status: 400,
      json: async () => ({ problems: [{ field: 'body', text: 'כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.' }] }),
    };
    await ready();
    fillValid();
    fireEvent.click(send());

    const problem = await screen.findByText('כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.');
    expect(body().getAttribute('aria-invalid')).toBe('true');
    expect(body().getAttribute('aria-describedby')).toBe(problem.parentElement?.id);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('does not crash on an answer that is not JSON', async () => {
    post = {
      ok: false,
      status: 413,
      json: async () => {
        throw new SyntaxError('Unexpected token');
      },
    };
    await ready();
    fillValid();
    fireEvent.click(send());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('שגיאה בשליחת ההודעה. נסו שוב.');
    expect(send().disabled).toBe(false);
  });

  it.each(['הודעה לא נשלחה: אין אמצעי תשלום.', 'לא ברור אם Meta קיבלה את ההודעה. בדקו ברשימה.'])(
    'shows the server wording %s unchanged and alone',
    async (metaError) => {
      post = { ok: false, status: 502, json: async () => ({ metaError }) };
      await ready();
      fillValid();
      fireEvent.click(send());
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe(metaError);
    },
  );

  it('says it is unclear when the network drops after sending', async () => {
    await ready();
    fillValid();
    vi.mocked(fetch).mockImplementationOnce(async () => {
      throw new TypeError('network');
    });
    // The first call was the list load, so the POST is the next one.
    fireEvent.click(send());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('לא ברור אם ההודעה נשלחה. כדאי לבדוק ברשימת ההודעות לפני ששולחים שוב.');
    expect(send().disabled).toBe(false);
  });

  it('says it is unclear on an unreadable answer with status 500 or above', async () => {
    post = {
      ok: false,
      status: 504,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    };
    await ready();
    fillValid();
    fireEvent.click(send());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('לא ברור אם ההודעה נשלחה. כדאי לבדוק ברשימת ההודעות לפני ששולחים שוב.');
  });

  it('shows a JSON error as it came', async () => {
    post = { ok: false, status: 500, json: async () => ({ error: 'שגיאה מהשרת' }) };
    await ready();
    fillValid();
    fireEvent.click(send());
    expect((await screen.findByRole('alert')).textContent).toBe('שגיאה מהשרת');
  });

  it('puts the preview between the fields and the send button', async () => {
    await ready();
    expect(screen.getAllByTestId('message-preview').length).toBe(1);
    expect(screen.getByText('כך ההודעה תיראה ב-WhatsApp').tagName).toMatch(/^H[1-6]$/);
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(body(), preview())).toBe(true);
    expect(before(url(), preview())).toBe(true);
    expect(before(preview(), send())).toBe(true);
  });

  it('clears the server problems of a field when it is edited', async () => {
    post = {
      ok: false,
      status: 400,
      json: async () => ({ problems: [{ field: 'body', text: 'בעיה מהשרת' }, { field: 'title', text: 'בעיית שם' }] }),
    };
    await ready();
    fillValid();
    fireEvent.click(send());
    await screen.findByText('בעיה מהשרת');
    type(body(), 'נוסח אחר לגמרי');
    expect(screen.queryByText('בעיה מהשרת')).toBeNull();
    expect(screen.getByText('בעיית שם')).toBeTruthy();
    expect(body().getAttribute('aria-invalid')).toBeNull();
  });

  it('says the list could not be loaded, and that a new message has no image', async () => {
    list = { ok: false, status: 500, json: async () => ({}) };
    await ready();
    expect(screen.getByText('לא הצלחנו לטעון את ההודעות הקיימות. אפשר לכתוב הודעה, אבל בלי תמונה.').getAttribute('role')).toBe('status');
  });

  it('says the original message could not be loaded when a copy was asked for', async () => {
    nav.query = 'from=5';
    list = { ok: false, status: 500, json: async () => ({}) };
    await ready();
    expect(screen.getByText('לא הצלחנו לטעון את ההודעה המקורית. רעננו את הדף ונסו שוב.').getAttribute('role')).toBe('status');
    expect(screen.queryByText(/בלי תמונה/)).toBeNull();
  });

  it('shows the login hint when the list answers 401', async () => {
    list = { ok: false, status: 401, json: async () => ({}) };
    await ready();
    expect(screen.getByText('יש להתחבר דרך עמוד האדמין').getAttribute('role')).toBe('status');
  });

  it('stops a body that repeats an approved message before sending', async () => {
    list = listOf([message({ id: 2, status: 'approved', body: 'היי, יש ספר חדש בחנות' })]);
    await ready();
    expect(toMetaBody('היי, יש ספר חדש בחנות')).toBe('היי, יש ספר חדש בחנות');
    fillValid();
    fireEvent.click(send());
    expect(screen.getByText('כבר יש הודעה עם הטקסט הזה. Meta דורשת טקסט שונה בכל הודעה.')).toBeTruthy();
    expect(posts.length).toBe(0);
  });

  it('still works when the list of messages cannot be loaded', async () => {
    list = { ok: false, status: 500, json: async () => ({}) };
    await ready();
    fillValid();
    fireEvent.click(send());
    await waitFor(() => expect(posts.length).toBe(1));
  });

  it('a copy of a draft brings back the text and button, replaces it, and asks for the image again', async () => {
    nav.query = 'from=5';
    list = listOf([message({ id: 5, imageUrl: 'https://blob.test/a.png' })]);
    await ready();
    await waitFor(() => expect(title().value).toBe('ספר חדש'));
    expect(body().value).toBe('היי «שם פרטי», יש ספר חדש');
    expect(label().value).toBe('לצפייה');
    expect(url().value).toBe('https://example.test/book');
    expect(screen.getByText('צריך לבחור את התמונה שוב.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('תמונה'), {
      target: { files: [new File([new Uint8Array(10)], 'a.png', { type: 'image/png' })] },
    });
    expect(screen.queryByText('צריך לבחור את התמונה שוב.')).toBeNull();

    type(body(), 'היי «שם פרטי», יש ספר חדש מאוד');
    fireEvent.click(send());
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].get('replacesId')).toBe('5');
    expect((posts[0].get('image') as File).name).toBe('a.png');
  });

  it('a copy of a message that was already sent does not replace it', async () => {
    nav.query = 'from=5';
    list = listOf([message({ id: 5, status: 'approved' })]);
    await ready();
    await waitFor(() => expect(title().value).toBe('ספר חדש'));
    expect(screen.queryByText('צריך לבחור את התמונה שוב.')).toBeNull();
    type(body(), 'נוסח אחר לגמרי');
    fireEvent.click(send());
    await waitFor(() => expect(posts.length).toBe(1));
    expect(posts[0].get('replacesId')).toBe('');
  });

  it('hides the image field when images are off, and does not ask for the image again', async () => {
    nav.query = 'from=5';
    list = listOf([message({ id: 5, imageUrl: 'https://blob.test/a.png' })], false);
    await ready();
    await waitFor(() => expect(title().value).toBe('ספר חדש'));
    expect(screen.queryByLabelText('תמונה')).toBeNull();
    expect(screen.queryByText('צריך לבחור את התמונה שוב.')).toBeNull();
  });

  it('refuses an image over 4MB in the browser and sends nothing', async () => {
    await ready();
    fillValid();
    const big = new File([new Uint8Array(10)], 'big.jpg', { type: 'image/jpeg' });
    Object.defineProperty(big, 'size', { value: 4_000_001 });
    fireEvent.change(screen.getByLabelText('תמונה'), { target: { files: [big] } });
    fireEvent.click(send());
    expect(screen.getByText('התמונה גדולה מדי: עד 4MB.')).toBeTruthy();
    expect(screen.getByLabelText('תמונה').getAttribute('aria-invalid')).toBe('true');
    expect(posts.length).toBe(0);
  });

  it('shows the chosen image in the preview and releases it when it changes', async () => {
    await ready();
    const file = new File([new Uint8Array(10)], 'a.png', { type: 'image/png' });
    fireEvent.change(screen.getByLabelText('תמונה'), { target: { files: [file] } });
    expect(preview().querySelector('img')?.getAttribute('src')).toBe('blob:preview');
    cleanup();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview');
  });

  it('body text is shown as text, never as HTML', async () => {
    await ready();
    type(body(), '<img src=x onerror=alert(1)>');
    expect(preview().querySelector('img')).toBeNull();
    expect(preview().textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('previews the link button and always the opt-out button', async () => {
    await ready();
    expect(preview().textContent).toContain('הסרה מרשימה');
    expect(preview().textContent).not.toContain('לצפייה');
    type(label(), 'לצפייה');
    expect(preview().textContent).toContain('לצפייה');
    expect(screen.getByText('כפתור "הסרה מרשימה" מצורף לכל הודעה.')).toBeTruthy();
  });

  it('counts the body the way the check does', async () => {
    await ready();
    type(body(), 'היי «שם פרטי», שלום');
    expect(screen.getByText('15 / 1,024')).toBeTruthy();
  });
});
