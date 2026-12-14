import { describe, expect, it } from 'vitest';
import { describeError, redact } from './redact';

const WAMID = 'wamid.HBgMOTcyNTAxMjM0NTY3FQIAEhgUM0VCMDRBQjM2RTRDMEQ5NkU4NjMA';

describe('redact', () => {
  it('hides emails and runs of 7 or more digits, and keeps a 6 digit Meta code', () => {
    expect(redact('bad 972501234567 for dana@example.test code 131026')).toBe(
      'bad [number] for [email] code 131026',
    );
  });

  it('hides a WhatsApp message id, which decodes to the sender\'s number', () => {
    expect(redact(`Key (wamid)=(${WAMID}) already exists`)).toBe('Key (wamid)=([wamid]) already exists');
  });
});

describe('redact, access tokens', () => {
  it('hides a Meta access token, also when it holds a long run of digits', () => {
    expect(redact('bad token EAAB1234567890abcdefXYZ in request')).toBe('bad token [token] in request');
    expect(redact('EAAGm0123456789012345678 and code 190')).toBe('[token] and code 190');
  });

  it('leaves short words that start with EAA alone', () => {
    expect(redact('EAA short')).toBe('EAA short');
  });
});

describe('describeError', () => {
  it('redacts an error message and does not dump other values', () => {
    expect(describeError(new Error(`no row for ${WAMID}`))).toBe('no row for [wamid]');
    expect(describeError('plain 0501234567')).toBe('plain [number]');
  });
});
