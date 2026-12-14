// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RemovePerson } from './RemovePerson';

const FAILED = 'ההסרה לא הושלמה. נסו שוב.';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const reply = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
const unreadable = (status: number) => ({
  ok: status < 300,
  status,
  json: async () => {
    throw new SyntaxError('html');
  },
});

const field = () => screen.getByLabelText('מספר טלפון') as HTMLInputElement;

function setup() {
  const onRemoved = vi.fn();
  render(<RemovePerson onRemoved={onRemoved} />);
  return { onRemoved };
}

function submit(phone = '0501234567') {
  fireEvent.change(field(), { target: { value: phone } });
  fireEvent.click(screen.getByRole('button', { name: 'הסרה מהרשימה' }));
}

describe('RemovePerson', () => {
  it('has a title, a labelled left-to-right phone field and says what the removal covers', () => {
    setup();
    expect(screen.getByRole('heading', { name: 'הסרת מספר' })).toBeTruthy();
    expect(field().type).toBe('tel');
    expect(field().getAttribute('dir')).toBe('ltr');
    expect(
      screen.getByText('מי שמוסר לא יקבל יותר הודעות שיווקיות בוואטסאפ ובמייל. אי אפשר לבטל מכאן.'),
    ).toBeTruthy();
  });

  it('posts the number, announces the success, clears the field and has the page load its list again', async () => {
    const fetchMock = vi.fn(async () => reply(200, { removed: true }));
    vi.stubGlobal('fetch', fetchMock);
    const { onRemoved } = setup();
    submit(' 0501234567 ');
    const text = await screen.findByText('המספר הוסר.');
    expect(text.closest('[role="status"]')).not.toBeNull();
    expect(field().value).toBe('');
    expect(onRemoved).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin/whatsapp/opt-outs');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ phone: '0501234567' });
  });

  it('shows a text from the server as it is and keeps the number', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(400, { error: 'זה לא נראה כמו מספר נייד.' })));
    const { onRemoved } = setup();
    submit('123');
    expect((await screen.findByRole('alert')).textContent).toBe('זה לא נראה כמו מספר נייד.');
    expect(field().value).toBe('123');
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('asks to log in again on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(401, { error: 'Unauthorized' })));
    setup();
    submit();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('יש להתחבר דרך עמוד האדמין'));
  });

  it.each([
    ['a dropped connection', async () => { throw new TypeError('offline'); }],
    ['an answer that is not JSON', async () => unreadable(504)],
    ['a success that cannot be read', async () => unreadable(200)],
    ['a success that does not say the number was removed', async () => reply(200, {})],
  ])('says the removal was not completed after %s, and keeps the number', async (_what, answer) => {
    vi.stubGlobal('fetch', vi.fn(answer as () => Promise<unknown>));
    const { onRemoved } = setup();
    submit();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe(FAILED));
    expect(field().value).toBe('0501234567');
    expect(onRemoved).not.toHaveBeenCalled();
  });

  it('sends once on a double click and shows the running label meanwhile', async () => {
    let finish: (value: unknown) => void = () => {};
    const fetchMock = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
    vi.stubGlobal('fetch', fetchMock);
    setup();
    fireEvent.change(field(), { target: { value: '0501234567' } });
    const button = screen.getByRole('button', { name: 'הסרה מהרשימה' });
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.submit(field().closest('form')!);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'מסירים...' })).toBeTruthy();
    finish(reply(200, { removed: true }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'הסרה מהרשימה' })).toBeTruthy());
  });

  it('does not send an empty number', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    setup();
    submit('   ');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
