// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConnectionStrip } from './ConnectionStrip';

const ACCOUNT = { displayPhoneNumber: '+972 50', status: 'CONNECTED', qualityRating: 'GREEN', dailyLimit: 250 };

function answer(body: unknown, ok = true) {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 500, json: async () => body })));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ConnectionStrip', () => {
  it('shows the limit when connected', async () => {
    answer({ state: 'connected', dryRun: false, account: ACCOUNT });
    render(<ConnectionStrip />);
    expect(await screen.findByText('המספר מחובר. Meta מאפשרת עד 250 אנשים ביממה.')).toBeTruthy();
    expect(screen.queryByText(/מצב ניסיון/)).toBeNull();
  });

  it('formats a large limit with he-IL separators', async () => {
    answer({ state: 'connected', dryRun: false, account: { ...ACCOUNT, dailyLimit: 10_000 } });
    render(<ConnectionStrip />);
    expect(await screen.findByText(`המספר מחובר. Meta מאפשרת עד ${(10_000).toLocaleString('he-IL')} אנשים ביממה.`)).toBeTruthy();
  });

  it('drops the second sentence when the limit is unknown', async () => {
    answer({ state: 'connected', dryRun: false, account: { ...ACCOUNT, dailyLimit: null } });
    render(<ConnectionStrip />);
    expect(await screen.findByText('המספר מחובר.')).toBeTruthy();
  });

  it('shows both lines when connected in dry run', async () => {
    answer({ state: 'connected', dryRun: true, account: ACCOUNT });
    render(<ConnectionStrip />);
    expect(await screen.findByText(/המספר מחובר/)).toBeTruthy();
    expect(screen.getByText('מצב ניסיון: לא נשלחות הודעות ללקוחות')).toBeTruthy();
  });

  it('lets a mode given by the page win over the one in its own answer, both ways', async () => {
    answer({ state: 'connected', dryRun: true, account: ACCOUNT });
    render(<ConnectionStrip dryRun={false} />);
    expect(await screen.findByText(/המספר מחובר/)).toBeTruthy();
    expect(screen.queryByText(/מצב ניסיון/)).toBeNull();
    cleanup();

    answer({ state: 'connected', dryRun: false, account: ACCOUNT });
    render(<ConnectionStrip dryRun />);
    expect(await screen.findByText(/המספר מחובר/)).toBeTruthy();
    expect(screen.getByText('מצב ניסיון: לא נשלחות הודעות ללקוחות')).toBeTruthy();
  });

  it('shows the reason on an error', async () => {
    answer({ state: 'error', dryRun: true, reason: 'hub token request failed with status 404' });
    render(<ConnectionStrip />);
    expect(await screen.findByText('אין חיבור ל-WhatsApp: hub token request failed with status 404')).toBeTruthy();
  });

  it('says WhatsApp is not set up', async () => {
    answer({ state: 'not-configured' });
    render(<ConnectionStrip />);
    expect(await screen.findByText('הוואטסאפ עוד לא מוגדר באתר.')).toBeTruthy();
  });

  it('renders nothing while loading, on a failed request and on an unknown answer', async () => {
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { container, unmount } = render(<ConnectionStrip />);
    expect(container.innerHTML).toBe('');
    unmount();

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    const failed = render(<ConnectionStrip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(failed.container.innerHTML).toBe('');
    failed.unmount();

    answer({ error: 'no' }, false);
    const bad = render(<ConnectionStrip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(bad.container.innerHTML).toBe('');
    bad.unmount();

    answer({ state: 'something-new' });
    const unknown = render(<ConnectionStrip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(unknown.container.innerHTML).toBe('');
  });

  it('renders nothing when a connected answer has no usable account', async () => {
    answer({ state: 'connected', dryRun: false, account: null });
    const noAccount = render(<ConnectionStrip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(noAccount.container.innerHTML).toBe('');
    noAccount.unmount();

    answer({ state: 'connected', dryRun: false, account: { displayPhoneNumber: '+972 50' } });
    const noLimit = render(<ConnectionStrip />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    await act(async () => {});
    expect(noLimit.container.innerHTML).toBe('');
  });
});
