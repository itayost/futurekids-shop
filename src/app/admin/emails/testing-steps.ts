import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import type { FakeEmails } from '@/components/admin/emails/testing';
import { openEmails } from './testing';

// Test helpers only: the check, send and result screens. The test file itself
// mocks next/navigation.

export const pass = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));
export const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
export const buttonNamed = (name: string | RegExp) => screen.queryByRole<HTMLButtonElement>('button', { name });
export const typeInto = (label: string | RegExp, text: string) =>
  fireEvent.change(screen.getByLabelText<HTMLInputElement>(label), { target: { value: text } });

export async function openAt(emails: FakeEmails, path: string) {
  const server = openEmails(emails, path);
  await pass();
  await pass();
  return server;
}

export function withScreenClock() {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-16T10:00:00.000Z') });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
}
