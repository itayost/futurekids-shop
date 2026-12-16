import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeEmails, type FakeEmails } from '@/components/admin/emails/testing';
import { openEmails } from './testing';

// Test helpers only: writing an email in the editor. The test file itself
// mocks next/navigation.

export const NEW = '/admin/emails/new';
export const LIST = '/admin/emails';
export const SAVE_AFTER_MS = 1500;
export const CONTINUE = 'להמשיך לבדיקה';

export const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
export const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
export const type = (label: string | RegExp, text: string) => fireEvent.change(field(label), { target: { value: text } });
export const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

export const write = () => {
  type('שם המייל', 'חידה לכל נר');
  type('שורת הנושא', 'חידה חדשה לכל ערב');
  type('כותרת בתוך המייל', 'חידה לכל נר');
  type('מה כותבים', 'היי «שם פרטי», יש חידה חדשה');
  type('לאן הכפתור מוביל', 'https://www.kidcode.org.il/');
  type('מה כתוב על הכפתור', 'להציץ בספר');
};

export const png = (size = 10, kind = 'image/png', name = 'cover.png') => new File([new Uint8Array(size)], name, { type: kind });
export const choose = (file: File) => fireEvent.change(screen.getByLabelText(/^תמונה למעלה/), { target: { files: [file] } });

export async function open(emails: FakeEmails = fakeEmails(), path = NEW) {
  const server = openEmails(emails, path);
  await pass();
  await pass();
  const saves = () => server.changes().filter(({ path: address }) => address.endsWith('/drafts'));
  return { emails, server, saves };
}

export function withEditorClock() {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-16T10:00:00.000Z') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:picture');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(async () => {
    cleanup();
    await pass(SAVE_AFTER_MS);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
}
