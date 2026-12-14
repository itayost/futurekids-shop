// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestSend } from './TestSend';

const UNCLEAR = 'לא ברור אם ההודעה נשלחה. כדאי לבדוק בטלפון לפני ששולחים שוב.';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function open() {
  fireEvent.click(screen.getByRole('button', { name: 'ניסיון על מספר אחד' }));
  return screen.getByLabelText('מספר טלפון') as HTMLInputElement;
}

async function submit(phone = '0501234567') {
  const field = open();
  fireEvent.change(field, { target: { value: phone } });
  fireEvent.click(screen.getByRole('button', { name: 'שליחת ניסיון' }));
  return field;
}

describe('TestSend', () => {
  it('is closed by default and opens a labelled left-to-right phone field', () => {
    render(<TestSend messageId={7} />);
    expect(screen.queryByLabelText('מספר טלפון')).toBeNull();
    const field = open();
    expect(field.type).toBe('tel');
    expect(field.getAttribute('dir')).toBe('ltr');
    expect(screen.getByText('מי שמקבל ניסיון יקבל גם את הקמפיין.')).toBeTruthy();
  });

  it('puts the focus on the phone field when it opens, and not before', () => {
    render(<TestSend messageId={7} />);
    expect(document.activeElement).toBe(document.body);
    const field = open();
    expect(document.activeElement).toBe(field);
  });

  it('leaves the focus where it is while the number is sent', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { sent: true })));
    render(<TestSend messageId={7} />);
    const field = open();
    fireEvent.change(field, { target: { value: '0501234567' } });
    const button = screen.getByRole('button', { name: 'שליחת ניסיון' });
    button.focus();
    fireEvent.click(button);
    await screen.findByText('Meta קיבלה את ההודעה. היא אמורה להגיע תוך דקה.');
    expect(document.activeElement).toBe(button);
  });

  it('posts the number to the message and says Meta accepted it', async () => {
    const fetchMock = vi.fn(async () => reply(200, { sent: true }));
    vi.stubGlobal('fetch', fetchMock);
    render(<TestSend messageId={7} />);
    const field = await submit();
    expect(await screen.findByText('Meta קיבלה את ההודעה. היא אמורה להגיע תוך דקה.')).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/whatsapp/messages/7/test');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ phone: '0501234567' });
    expect(field.value).toBe('0501234567');
  });

  it('says nothing was sent in dry run', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { sent: false })));
    render(<TestSend messageId={7} />);
    await submit();
    expect(await screen.findByText('מצב ניסיון: ההודעה לא נשלחה.')).toBeTruthy();
  });

  it('shows a text from the server as it is, and keeps the number', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(409, { error: 'אי אפשר לשלוח בלילה ובשבת.' })));
    render(<TestSend messageId={7} />);
    const field = await submit();
    expect((await screen.findByRole('alert')).textContent).toBe('אי אפשר לשלוח בלילה ובשבת.');
    expect(field.value).toBe('0501234567');
  });

  it('says it is unclear after a dropped connection', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    render(<TestSend messageId={7} />);
    await submit();
    expect((await screen.findByRole('alert')).textContent).toBe(UNCLEAR);
  });

  it('says it is unclear after a 5xx that cannot be read', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 504, json: async () => { throw new Error('html'); } })));
    render(<TestSend messageId={7} />);
    await submit();
    expect((await screen.findByRole('alert')).textContent).toBe(UNCLEAR);
  });

  it('gives a plain error for any other failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404, json: async () => { throw new Error('html'); } })));
    render(<TestSend messageId={7} />);
    await submit();
    expect((await screen.findByRole('alert')).textContent).toBe('שגיאה בשליחת הניסיון. נסו שוב.');
  });

  it('announces a success to screen readers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(200, { sent: true })));
    render(<TestSend messageId={7} />);
    await submit();
    const text = await screen.findByText('Meta קיבלה את ההודעה. היא אמורה להגיע תוך דקה.');
    expect(text.closest('[role="status"]')).not.toBeNull();
  });

  it('sends once on a double click and shows the running label meanwhile', async () => {
    let finish: (value: unknown) => void = () => {};
    const fetchMock = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    render(<TestSend messageId={7} />);
    const field = open();
    fireEvent.change(field, { target: { value: '0501234567' } });
    const button = screen.getByRole('button', { name: 'שליחת ניסיון' });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(field.closest('form')!);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'שולחים...' })).toBeTruthy();
    finish(reply(200, { sent: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'שליחת ניסיון' })).toBeTruthy());
  });

  it('does not send an empty number', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    render(<TestSend messageId={7} />);
    open();
    fireEvent.click(screen.getByRole('button', { name: 'שליחת ניסיון' }));
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
