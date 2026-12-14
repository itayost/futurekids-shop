// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MarketingMessage, MessagesPayload } from '@/lib/wa-marketing/types';
import WhatsappMessagesPage from './page';

function message(overrides: Partial<MarketingMessage>): MarketingMessage {
  return {
    id: 1,
    name: 'wa_20261214_abc123',
    title: 'ספר חדש',
    body: 'היי «שם פרטי», יש ספר חדש',
    imageUrl: null,
    button: null,
    status: 'draft',
    statusNote: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

function stubFetch(list: { ok: boolean; status: number; json: () => Promise<unknown> }) {
  return vi.fn(async (url: string) =>
    url.includes('/connection') ? { ok: true, status: 200, json: async () => ({ state: 'not-configured' }) } : list,
  );
}

function payload(messages: MarketingMessage[], refreshed = true): MessagesPayload {
  return { messages, refreshed, imagesEnabled: true };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('admin WhatsApp messages page', () => {
  it('shows each message with its status pill, example text and note', async () => {
    const messages = [
      message({ id: 1, status: 'draft' }),
      message({ id: 2, title: 'שנייה', status: 'pending' }),
      message({ id: 3, title: 'שלישית', status: 'approved' }),
      message({ id: 4, title: 'רביעית', status: 'rejected', statusNote: 'INVALID_FORMAT' }),
      message({ id: 5, title: 'חמישית', status: 'unavailable' }),
    ];
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload(messages) }));
    render(<WhatsappMessagesPage />);

    expect(await screen.findByText('ספר חדש')).toBeTruthy();
    for (const pill of ['לא נשלחה לאישור', 'בבדיקה של Meta', 'מאושרת', 'נדחתה', 'לא זמינה']) {
      expect(screen.getByText(pill)).toBeTruthy();
    }
    expect(screen.getAllByText('היי דנה, יש ספר חדש').length).toBe(5);
    expect(screen.getByText('Meta דחתה: מבנה ההודעה לא תקין.')).toBeTruthy();
    expect(screen.queryByText('INVALID_FORMAT')).toBeNull();
  });

  it('copies a message to the editor with its id in the address', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload([message({ id: 7 })]) }));
    render(<WhatsappMessagesPage />);
    const copy = await screen.findByText('שכפול לעריכה');
    expect(copy.getAttribute('href')).toBe('/admin/whatsapp/messages/new?from=7');
  });

  it('offers a send to the list only on approved messages', async () => {
    const messages = [message({ id: 3, status: 'approved' }), message({ id: 4, title: 'ממתינה', status: 'pending' })];
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload(messages) }));
    render(<WhatsappMessagesPage />);
    const send = await screen.findAllByText('שליחה לרשימה');
    expect(send.length).toBe(1);
    expect(send[0].getAttribute('href')).toBe('/admin/whatsapp/campaigns?message=3');
  });

  it('offers a test send on approved messages only', async () => {
    const messages = [message({ id: 3, status: 'approved' }), message({ id: 4, title: 'ממתינה', status: 'pending' })];
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload(messages) }));
    render(<WhatsappMessagesPage />);
    const open = await screen.findAllByRole('button', { name: 'ניסיון על מספר אחד' });
    expect(open.length).toBe(1);
  });

  it('links to a new message and marks its own tab as open', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload([]) }));
    render(<WhatsappMessagesPage />);
    expect(screen.getByText('הודעה חדשה').getAttribute('href')).toBe('/admin/whatsapp/messages/new');
    expect(screen.getByText('הודעות', { selector: 'a' }).getAttribute('aria-current')).toBe('page');
    await screen.findByText('עוד אין הודעות. כותבים אחת ושולחים לאישור של Meta.');
  });

  it('warns that statuses may be old when Meta could not be refreshed', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload([message({})], false) }));
    render(<WhatsappMessagesPage />);
    expect(await screen.findByText('לא הצלחנו לרענן מול Meta. אלה הסטטוסים האחרונים ששמורים אצלנו.')).toBeTruthy();
  });

  it('shows the login hint on 401 and an error on failure', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: false, status: 401, json: async () => ({}) }));
    render(<WhatsappMessagesPage />);
    await waitFor(() => expect(screen.getByText('יש להתחבר דרך עמוד האדמין')).toBeTruthy());
    cleanup();

    vi.stubGlobal('fetch', stubFetch({ ok: false, status: 500, json: async () => ({}) }));
    render(<WhatsappMessagesPage />);
    await waitFor(() => expect(screen.getByText('שגיאה בטעינת ההודעות')).toBeTruthy());
  });

  it('does not render message text as HTML', async () => {
    const body = '<img src=x onerror=alert(1)>';
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload([message({ body })]) }));
    const { container } = render(<WhatsappMessagesPage />);
    await screen.findByText(body);
    expect(container.querySelector('img')).toBeNull();
  });
});
