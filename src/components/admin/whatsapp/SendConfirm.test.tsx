// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SendConfirm } from './SendConfirm';

afterEach(cleanup);

function setup(overrides: Partial<Parameters<typeof SendConfirm>[0]> = {}) {
  const onSend = vi.fn();
  render(
    <SendConfirm count={120} dailyCap={200} dryRun={false} sending={false} error={null} focusOnMount={false} onFocused={() => {}} onSend={onSend} {...overrides} />,
  );
  return { onSend };
}

const input = () => screen.getByLabelText('מספר האנשים') as HTMLInputElement;
const send = () => screen.getByRole('button', { name: 'שליחה' }) as HTMLButtonElement;
const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } });

describe('SendConfirm', () => {
  it('asks to type the count, and the send button works only when the typed number equals it', () => {
    setup();
    expect(screen.getByText('ההודעה תישלח ל-120 אנשים. לאישור מקלידים 120.')).toBeTruthy();
    type(input(), '12');
    expect(send().disabled).toBe(true);
    type(input(), '120');
    expect(send().disabled).toBe(false);
    type(input(), '1200');
    expect(send().disabled).toBe(true);
  });

  it('trims the typed value and compares it as text', () => {
    setup();
    type(input(), ' 120 ');
    expect(send().disabled).toBe(false);
    type(input(), '0120');
    expect(send().disabled).toBe(true);
    type(input(), '1e2');
    expect(send().disabled).toBe(true);
  });

  it('shows a large count without a thousands separator', () => {
    setup({ count: 1234 });
    expect(screen.getByText(/ההודעה תישלח ל-1234 אנשים\. לאישור מקלידים 1234\./)).toBeTruthy();
  });

  it('uses the singular for one person', () => {
    setup({ count: 1 });
    expect(screen.getByText('ההודעה תישלח לאדם אחד. לאישור מקלידים 1.')).toBeTruthy();
  });

  it('never fills the number in, and sets the input up for typing a number', () => {
    setup();
    expect(input().value).toBe('');
    expect(input().getAttribute('inputmode')).toBe('numeric');
    expect(input().getAttribute('dir')).toBe('ltr');
    expect(input().getAttribute('autocomplete')).toBe('off');
  });

  it('says how many days it takes only above the daily cap', () => {
    setup({ count: 450 });
    expect(screen.getByText('נשלחות עד 200 הודעות ביממה, אז זה ייקח כ-3 ימים.')).toBeTruthy();
    cleanup();
    setup({ count: 200 });
    expect(screen.queryByText(/נשלחות עד/)).toBeNull();
  });

  it('says in dry run that nobody gets the message, and names the button for it', () => {
    setup({ dryRun: true });
    expect(screen.getByText('מצב ניסיון: ההודעה לא תישלח ללקוחות.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'התחלת ניסיון' })).toBeTruthy();
  });

  it('says in words that a real send reaches customers, and does not mention dry run', () => {
    setup();
    expect(screen.getByText('שליחה אמיתית: ההודעה תגיע ללקוחות.')).toBeTruthy();
    expect(screen.queryByText(/מצב ניסיון/)).toBeNull();
  });

  it('does not say a real send in dry run', () => {
    setup({ dryRun: true });
    expect(screen.queryByText(/שליחה אמיתית/)).toBeNull();
  });

  it('with a count of zero shows the empty explanation instead of the input and the button', () => {
    setup({ count: 0 });
    expect(screen.getByText('כל מי שברשימה כבר קיבל את ההודעה הזאת, או שהרשימה ריקה.')).toBeTruthy();
    expect(screen.queryByLabelText('מספר האנשים')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('sends when the form is submitted with the right number, and not otherwise', () => {
    const { onSend } = setup();
    type(input(), '119');
    fireEvent.submit(input().closest('form')!);
    expect(onSend).not.toHaveBeenCalled();
    type(input(), '120');
    fireEvent.submit(input().closest('form')!);
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('shows a working label and disables the button while sending', () => {
    setup({ sending: true });
    type(input(), '120');
    const button = screen.getByRole('button', { name: 'שולחים...' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });

  it('announces an error', () => {
    setup({ error: 'שגיאה' });
    expect(screen.getByText('שגיאה').closest('[role="alert"]')).toBeTruthy();
  });

  it('tells the page once it has put the focus on the number', () => {
    const onFocused = vi.fn();
    setup({ focusOnMount: true, onFocused });
    expect(onFocused).toHaveBeenCalledTimes(1);
  });

  it('puts the focus on the number only when asked to', () => {
    setup();
    expect(document.activeElement).not.toBe(input());
    cleanup();
    setup({ focusOnMount: true });
    expect(document.activeElement).toBe(input());
  });
});
