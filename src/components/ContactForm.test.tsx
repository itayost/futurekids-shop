// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

import ContactForm from './ContactForm';

const fetchMock = vi.fn();

function fillIn() {
  fireEvent.change(screen.getByLabelText('שם מלא'), { target: { value: 'דנה' } });
  fireEvent.change(screen.getByLabelText('אימייל'), { target: { value: 'dana@example.test' } });
  fireEvent.change(screen.getByLabelText('נושא'), { target: { value: 'סדנה' } });
  fireEvent.change(screen.getByLabelText('הודעה'), { target: { value: 'שלום' } });
}

const button = () => screen.getByRole<HTMLButtonElement>('button');
const answer = (body: object, status = 200) => new Response(JSON.stringify(body), { status });

describe('ContactForm', () => {
  beforeEach(() => {
    push.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('sends one message however many times the button is pressed while waiting', async () => {
    let finish: (res: Response) => void = () => {};
    fetchMock.mockReturnValue(new Promise<Response>((resolve) => { finish = resolve; }));
    render(<ContactForm />);
    fillIn();

    for (let i = 0; i < 6; i++) fireEvent.click(button());
    fireEvent.submit(button().form!);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(button().disabled).toBe(true);
    expect(button().textContent).toContain('שולחים');

    finish(answer({ success: true }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/contact?success=true'));
    expect(button().disabled).toBe(true);
  });

  it('sends what was typed to the shop itself', async () => {
    fetchMock.mockResolvedValue(answer({ success: true }));
    render(<ContactForm />);
    fillIn();
    fireEvent.click(button());

    await waitFor(() => expect(push).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/contact');
    expect(JSON.parse(init.body)).toEqual({
      name: 'דנה', email: 'dana@example.test', subject: 'סדנה', message: 'שלום', website: '',
    });
  });

  it.each([
    ['the shop refuses', () => fetchMock.mockResolvedValue(answer({ success: false, message: 'לא נשלח' }, 502)), 'לא נשלח'],
    ['the network fails', () => fetchMock.mockRejectedValue(new Error('offline')), 'hello@kidcode.org.il'],
  ])('keeps the text and lets the visitor try again when %s', async (_, arrange, text) => {
    arrange();
    render(<ContactForm />);
    fillIn();
    fireEvent.click(button());

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain(text));
    expect(button().disabled).toBe(false);
    expect(screen.getByLabelText<HTMLTextAreaElement>('הודעה').value).toBe('שלום');
    expect(push).not.toHaveBeenCalled();
  });
});
