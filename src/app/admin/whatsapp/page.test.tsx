// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WhatsappAdminPage from './page';

const payload = {
  stats: { started: 12, sent: 31, recovered: 4 },
  sequences: [
    {
      id: 1,
      createdAt: '2026-12-01T10:00:00.000Z',
      firstName: 'דנה',
      phone: '+972501234567',
      email: 'dana@example.com',
      status: 'converted',
      steps: [
        { step: 1, status: 'sent', sentAt: '2026-12-01T10:15:00.000Z' },
        { step: 2, status: 'dry_run', sentAt: null },
      ],
      convertedAt: '2026-12-01T12:00:00.000Z',
    },
  ],
  optOuts: [{ phone: '+972509999999', reason: 'button', optedOutAt: '2026-12-02T08:00:00.000Z' }],
};

/** Answers each address on its own: the page and its strip call different routes. */
function stubFetch(pageAnswer: { ok: boolean; status: number; json: () => Promise<unknown> }) {
  return vi.fn(async (url: string) =>
    url.includes('/connection')
      ? { ok: true, status: 200, json: async () => ({ state: 'not-configured' }) }
      : pageAnswer,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('admin WhatsApp page', () => {
  it('renders stats, labels, ltr phone and opt-out reason', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload }));
    const { container } = render(<WhatsappAdminPage />);

    expect(await screen.findByText('12')).toBeTruthy();
    expect(screen.getByText('31')).toBeTruthy();
    expect(screen.getByText('4')).toBeTruthy();
    expect(screen.getByText('קנה')).toBeTruthy();
    expect(screen.getByText(/ניסיון/)).toBeTruthy();
    const phone = screen.getByText('+972501234567');
    expect(phone.getAttribute('dir')).toBe('ltr');
    expect(container.querySelector('[dir="ltr"]')).toBeTruthy();
    expect(screen.getByText('כפתור הסרה')).toBeTruthy();
  });

  it('says no one has opted out yet when the list is empty', async () => {
    const empty = { ...payload, optOuts: [] };
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => empty }));
    render(<WhatsappAdminPage />);
    expect(await screen.findByText('אין הסרות עדיין')).toBeTruthy();
  });

  it('shows the login hint on 401', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: false, status: 401, json: async () => ({}) }));
    render(<WhatsappAdminPage />);
    await waitFor(() => expect(screen.getByText('יש להתחבר דרך עמוד האדמין')).toBeTruthy());
  });

  it('shows the tabs with the open one marked, and the strip', async () => {
    vi.stubGlobal('fetch', stubFetch({ ok: true, status: 200, json: async () => payload }));
    render(<WhatsappAdminPage />);
    expect(screen.getByText('תזכורות', { selector: 'a' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('רשימת תפוצה').getAttribute('aria-current')).toBeNull();
    expect(await screen.findByText('הוואטסאפ עוד לא מוגדר באתר.')).toBeTruthy();
  });
});
