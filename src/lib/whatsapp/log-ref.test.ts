import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { wamidRef } from './log-ref';

// A realistic message id. Base64-decoded, it carries the sender's number.
const WAMID = 'wamid.HBgMOTcyNTAxMjM0NTY3FQIAEhgUM0VCMDRBQjM2RTRDMEQ5NkU4NjMA';

describe('wamidRef', () => {
  it('is the first 12 hex characters of the id\'s sha256', () => {
    const expected = createHash('sha256').update(WAMID).digest('hex').slice(0, 12);
    expect(wamidRef(WAMID)).toBe(expected);
    expect(wamidRef(WAMID)).toMatch(/^[0-9a-f]{12}$/);
  });

  it('is stable, so log lines about one message can be matched up', () => {
    expect(wamidRef(WAMID)).toBe(wamidRef(WAMID));
  });

  it('tells different messages apart', () => {
    expect(wamidRef(WAMID)).not.toBe(wamidRef(`${WAMID}A`));
  });

  it('carries neither the id nor the number inside it', () => {
    const ref = wamidRef(WAMID);
    expect(ref).not.toContain('HBgM');
    expect(ref).not.toContain('972501234567');
  });
});
