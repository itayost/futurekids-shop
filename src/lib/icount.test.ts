import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findReceiptsIssuedBetween, getClientEmail } from './icount';

// Shaped like a real doc/search answer at detail_level 2 (values made up).
const ROW = {
  doctype: 'invrec',
  docnum: '1042',
  timeissued: '2026-12-07T20:22:10+00:00',
  client_id: '311',
  total: '390',
  totalwithvat: '390',
  is_cancelled: 0,
};

let calls: Array<{ url: string; body: Record<string, unknown> }>;
let answer: unknown;

beforeEach(() => {
  vi.stubEnv('ICOUNT_CID', 'cid');
  vi.stubEnv('ICOUNT_USER', 'user');
  vi.stubEnv('ICOUNT_PASS', 'pass');
  calls = [];
  answer = { status: true, results_list: [ROW] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init?.body)) });
      return { ok: true, json: async () => answer };
    })
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const FROM = new Date('2026-12-07T20:00:00Z');
const TO = new Date('2026-12-07T22:00:00Z');

describe('findReceiptsIssuedBetween', () => {
  it('searches the payment page receipts issued in the window', async () => {
    await findReceiptsIssuedBetween(FROM, TO);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.icount.co.il/api/v3.php/doc/search');
    expect(calls[0].body).toMatchObject({
      cid: 'cid',
      user: 'user',
      pass: 'pass',
      doctype: 'invrec',
      start_ts: FROM.getTime() / 1000,
      end_ts: TO.getTime() / 1000,
      detail_level: 2,
    });
  });

  it('returns each receipt with its client, total, issue time and cancellation', async () => {
    answer = { status: true, results_list: [ROW, { ...ROW, docnum: '1043', totalwithvat: '149.5', is_cancelled: 1 }] };

    const receipts = await findReceiptsIssuedBetween(FROM, TO);

    expect(receipts).toEqual([
      { doctype: 'invrec', docnum: '1042', clientId: '311', total: 390, issuedAt: Date.parse(ROW.timeissued), cancelled: false },
      { doctype: 'invrec', docnum: '1043', clientId: '311', total: 149.5, issuedAt: Date.parse(ROW.timeissued), cancelled: true },
    ]);
  });

  // iCount answers an empty window with an error, not an empty list.
  it('returns no receipts when iCount found none in the window', async () => {
    answer = { status: false, reason: 'no_results_found' };

    await expect(findReceiptsIssuedBetween(FROM, TO)).resolves.toEqual([]);
  });

  it('fails when iCount refuses the search for any other reason', async () => {
    answer = { status: false, reason: 'auth_failed', error_description: 'bad credentials' };

    await expect(findReceiptsIssuedBetween(FROM, TO)).rejects.toThrow('auth_failed');
  });

  it('leaves out rows it cannot read', async () => {
    answer = {
      status: true,
      results_list: [
        ROW,
        { ...ROW, docnum: '7', totalwithvat: 'abc' },
        { ...ROW, docnum: '8', timeissued: 'never' },
        { ...ROW, docnum: '9', client_id: '' },
        null,
      ],
    };

    const receipts = await findReceiptsIssuedBetween(FROM, TO);

    expect(receipts.map((r) => r.docnum)).toEqual(['1042']);
  });
});

describe('getClientEmail', () => {
  it("returns the email on the receipt's client record", async () => {
    answer = { status: true, client_info: { client_id: '311', email: 'Buyer@Example.com ' } };

    await expect(getClientEmail('311')).resolves.toBe('Buyer@Example.com ');
    expect(calls[0].url).toBe('https://api.icount.co.il/api/v3.php/client/info');
    expect(calls[0].body).toMatchObject({ cid: 'cid', client_id: 311 });
  });

  it('returns null for a client with no email or a client iCount does not know', async () => {
    answer = { status: true, client_info: { client_id: '311', email: '' } };
    await expect(getClientEmail('311')).resolves.toBeNull();

    answer = { status: false, reason: 'client_not_found' };
    await expect(getClientEmail('311')).resolves.toBeNull();
  });

  it('fails when iCount refuses for any other reason', async () => {
    answer = { status: false, reason: 'auth_failed' };

    await expect(getClientEmail('311')).rejects.toThrow('auth_failed');
  });
});
