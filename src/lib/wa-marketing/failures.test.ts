import { describe, expect, it } from 'vitest';
import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import { failureKind, failureKindOfCode, pauseNote } from './failures';

const TABLE = {
  recipient: [130403, 130472, 131021, 131026, 131049, 131066],
  'opted-out': [131050],
  'retry-later': [1, 2, 4, 190, 80007, 130429, 131000, 131016, 131056, 131057, 133004],
} as const;

describe('failureKindOfCode', () => {
  for (const [kind, codes] of Object.entries(TABLE)) {
    for (const code of codes) {
      it(`code ${code} is ${kind}`, () => {
        expect(failureKindOfCode(code)).toBe(kind);
      });
    }
  }

  it('treats the payment code 131042 as an account problem', () => {
    expect(failureKindOfCode(131042)).toBe('account');
  });

  it('treats an unlisted code as an account problem', () => {
    expect(failureKindOfCode(999999)).toBe('account');
  });
});

describe('failureKind', () => {
  it('uses the Meta code of a send error', () => {
    expect(failureKind(new WhatsAppSendError('x', 131050))).toBe('opted-out');
    expect(failureKind(new WhatsAppSendError('x', 131042))).toBe('account');
  });

  it('sends the person back to the queue when the token could not be had', () => {
    expect(failureKind(new WhatsAppTokenError('no token'))).toBe('retry-later');
  });

  it('is unknown for a send error with no code', () => {
    expect(failureKind(new WhatsAppSendError('no message id', null))).toBe('unknown');
  });

  it('is unknown for a timeout or network error', () => {
    expect(failureKind(new DOMException('timeout', 'TimeoutError'))).toBe('unknown');
    expect(failureKind(new TypeError('fetch failed'))).toBe('unknown');
    expect(failureKind('boom')).toBe('unknown');
  });
});

describe('pauseNote', () => {
  it('explains a missing payment method', () => {
    expect(pauseNote(131042)).toBe('Meta לא קיבלה את התשלום: צריך אמצעי תשלום תקין בחשבון הוואטסאפ.');
  });

  it('names any other code', () => {
    expect(pauseNote(999999)).toBe('Meta עצרה את השליחה (קוד 999999).');
  });
});
