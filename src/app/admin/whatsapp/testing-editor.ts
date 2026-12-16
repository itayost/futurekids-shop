import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { openWhatsapp } from './testing';

// Test helpers only: writing a message in the editor. The test file itself
// mocks next/navigation.

export const NEW = '/admin/whatsapp/messages/new';
export const LIST = '/admin/whatsapp/messages';
export const SAVE_AFTER_MS = 1500;
export const SUBMIT = 'לשלוח לאישור של Meta';

export const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
export const field = (label: string | RegExp) => screen.getByLabelText<HTMLInputElement>(label);
export const type = (label: string | RegExp, text: string) => fireEvent.change(field(label), { target: { value: text } });
export const noteOf = (label: string | RegExp) =>
  document.getElementById(field(label).getAttribute('aria-describedby') ?? '')?.textContent ?? '';

export const write = () => {
  type('שם ההודעה', 'ספר החידות');
  type('מה כותבים ללקוחות', 'שלום, יש ספר חדש');
};

export const png = (size = 10, kind = 'image/png') => new File([new Uint8Array(size)], 'cover.png', { type: kind });
export const choose = (file: File) => fireEvent.change(screen.getByLabelText(/^תמונה/), { target: { files: [file] } });

export async function open(whatsapp = fakeWhatsapp(), path = NEW) {
  const server = openWhatsapp(whatsapp, path);
  await pass();
  await pass();
  const saves = () => server.changes().filter(({ path: address }) => address.endsWith('/drafts'));
  const submits = () => server.changes().filter(({ method, path: address }) => method === 'POST' && address.endsWith('/messages'));
  return { whatsapp, server, saves, submits };
}

export function withEditorClock() {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-14T10:00:00.000Z') });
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
