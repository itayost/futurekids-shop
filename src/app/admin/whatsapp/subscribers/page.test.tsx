// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WhatsappSubscribersPage from './page';

const subscribers = [
  { phone: '+972501234567', firstName: 'דנה', email: 'dana@example.test', consentedAt: '2026-12-10T10:00:00.000Z', optedOut: false },
  { phone: '+972509999999', firstName: '', email: 'gone@example.test', consentedAt: '2026-12-09T10:00:00.000Z', optedOut: true },
];

function stubFetch(page: { ok: boolean; status: number; json: () => Promise<unknown> }) {
  return vi.fn(async (url: string) =>
    url.includes('/connection') ? { ok: true, status: 200, json: async () => ({ state: 'not-configured' }) } : page,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('admin WhatsApp subscribers page', () => {
  it('shows phones and emails left to right and counts only active members', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => ({ subscribers }) }));
    render(<WhatsappSubscribersPage />);

    expect(await screen.findByText('+972501234567')).toBeTruthy();
    expect(screen.getByText('+972501234567').getAttribute('dir')).toBe('ltr');
    expect(screen.getByText('dana@example.test').getAttribute('dir')).toBe('ltr');
    expect(screen.getByText('נרשמים פעילים: 1')).toBeTruthy();
    expect(screen.getByText('הוסר מהרשימה')).toBeTruthy();
  });

  it('says there are no subscribers yet when the list is empty', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => ({ subscribers: [] }) }));
    render(<WhatsappSubscribersPage />);
    expect(await screen.findByText('עוד אין נרשמים לוואטסאפ')).toBeTruthy();
  });

  it('shows the login hint on 401 and an error on failure', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: false, status: 401, json: async () => ({}) }));
    render(<WhatsappSubscribersPage />);
    await waitFor(() => expect(screen.getByText('יש להתחבר דרך עמוד האדמין')).toBeTruthy());
    cleanup();

    vi.stubGlobal('fetch', stubFetch({ ok: false, status: 500, json: async () => ({}) }));
    render(<WhatsappSubscribersPage />);
    await waitFor(() => expect(screen.getByText('שגיאה בטעינת רשימת התפוצה')).toBeTruthy());
  });

  it('marks its own tab as the open page', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => ({ subscribers: [] }) }));
    render(<WhatsappSubscribersPage />);
    expect(screen.getByText('רשימת תפוצה', { selector: 'a' }).getAttribute('aria-current')).toBe('page');
    await screen.findByText('עוד אין נרשמים לוואטסאפ');
  });
});
