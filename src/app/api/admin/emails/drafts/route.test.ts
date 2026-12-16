import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  admin: true,
  saved: { id: 5, revision: 2 } as { id: number; revision: number } | null,
  stored: null as { content: { imageUrl: string | null } } | null,
  saves: [] as Array<Record<string, unknown>>,
  storeFails: false,
  stores: [] as unknown[][],
  fails: false,
}));

vi.mock('@/lib/admin-auth', () => ({
  isAdmin: async () => state.admin,
  unauthorized: () => Response.json({ error: 'Unauthorized' }, { status: 401 }),
}));
vi.mock('@/lib/email-campaigns/drafts', () => ({
  saveEmailDraft: async (input: Record<string, unknown>) => {
    if (state.fails) throw new Error('db down for dana@example.com');
    state.saves.push(input);
    return state.saved;
  },
  loadEmail: async () => state.stored,
}));
vi.mock('@/lib/wa-marketing/images', async (original) => ({
  ...(await original<typeof import('@/lib/wa-marketing/images')>()),
  storeImage: async (...args: unknown[]) => {
    state.stores.push(args);
    if (state.storeFails) throw new Error('blob down for dana@example.com');
    return 'https://blob.example/email-images/new.png';
  },
}));

import { POST } from './route';

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];

function formOf(fields: Record<string, string>, image?: File): Request {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.set(k, v);
  if (image) form.set('image', image);
  return new Request('http://localhost/api/admin/emails/drafts', { method: 'POST', body: form });
}

const base = { id: '', revision: '', editor: 'screen-1', name: 'n', subject: 's', headline: 'h', body: 'b' };
const png = (size = PNG.length) =>
  new File([new Uint8Array(Math.max(size, PNG.length)).map((_, i) => PNG[i] ?? 0)], 'a.png', { type: 'image/png' });

beforeEach(() => {
  Object.assign(state, {
    admin: true, saved: { id: 5, revision: 2 }, stored: null, saves: [], storeFails: false, stores: [], fails: false,
  });
  vi.stubEnv('BLOB_READ_WRITE_TOKEN', 'x');
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('POST /api/admin/emails/drafts', () => {
  it('is for the admin only', async () => {
    state.admin = false;
    expect((await POST(formOf(base))).status).toBe(401);
  });

  it('refuses a bad editor, a bad id, a missing revision and a huge text', async () => {
    expect((await POST(formOf({ ...base, editor: 'a b' }))).status).toBe(400);
    expect((await POST(formOf({ ...base, id: 'x' }))).status).toBe(400);
    expect((await POST(formOf({ ...base, id: '3' }))).status).toBe(400);
    expect((await POST(formOf({ ...base, name: 'x'.repeat(321) }))).status).toBe(400);
    expect((await POST(new Request('http://localhost/x', { method: 'POST', body: 'no' }))).status).toBe(400);
  });

  it('accepts a text exactly 4 times the limit', async () => {
    expect((await POST(formOf({ ...base, name: 'x'.repeat(320) }))).status).toBe(200);
  });

  it('saves a new draft and answers its id and revision', async () => {
    const res = await POST(formOf(base));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id: 5, revision: 2 });
    expect(state.saves[0]).toMatchObject({ id: null, revision: null, editor: 'screen-1' });
  });

  it('answers 409 when the draft is gone or moved', async () => {
    state.saved = null;
    const res = await POST(formOf({ ...base, id: '5', revision: '1' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toContain('המייל כבר נשלח');
  });

  it('stores a valid picture under email-images and uses it', async () => {
    const res = await POST(formOf(base, png()));
    expect(await res.json()).toEqual({ id: 5, revision: 2 });
    expect(state.stores[0][2]).toBe('email-images');
    expect((state.saves[0].content as { imageUrl: string }).imageUrl).toBe('https://blob.example/email-images/new.png');
  });

  it('keeps the stored picture with keepImage, and clears it without', async () => {
    state.stored = { content: { imageUrl: 'https://blob.example/old.png' } };
    await POST(formOf({ ...base, id: '5', revision: '1', keepImage: '1' }));
    expect((state.saves[0].content as { imageUrl: string }).imageUrl).toBe('https://blob.example/old.png');
    await POST(formOf({ ...base, id: '5', revision: '1' }));
    expect((state.saves[1].content as { imageUrl: null }).imageUrl).toBeNull();
  });

  it('keeps the words and the stored picture when the picture is too big', async () => {
    state.stored = { content: { imageUrl: 'https://blob.example/old.png' } };
    const res = await POST(formOf({ ...base, id: '5', revision: '1' }, png(2 * 1024 * 1024 + 1)));
    const body = await res.json();
    expect(body).toEqual({
      id: 5,
      revision: 2,
      imageProblem: { field: 'imageUrl', text: 'התמונה גדולה מדי: עד 2MB.' },
    });
    expect((state.saves[0].content as { imageUrl: string }).imageUrl).toBe('https://blob.example/old.png');
    expect(state.stores).toHaveLength(0);
  });

  it('keeps the words when the picture is the wrong type', async () => {
    const file = new File([new Uint8Array([1, 2, 3, 4])], 'a.gif', { type: 'image/gif' });
    const body = await (await POST(formOf(base, file))).json();
    expect(body.imageProblem.text).toBe('התמונה צריכה להיות JPG או PNG.');
    expect(body.id).toBe(5);
  });

  it('gives an image problem when Blob is off or the store fails', async () => {
    state.storeFails = true;
    expect((await (await POST(formOf(base, png()))).json()).imageProblem.text).toBe('לא הצלחנו לשמור את התמונה. נסו שוב.');
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
    vi.unstubAllEnvs();
    vi.stubEnv('BLOB_READ_WRITE_TOKEN', '');
    vi.stubEnv('BLOB_STORE_ID', '');
    state.storeFails = false;
    const body = await (await POST(formOf(base, png()))).json();
    expect(body.imageProblem.text).toBe('לא הצלחנו לשמור את התמונה. נסו שוב.');
    expect(state.stores).toHaveLength(1);
  });

  it('logs a save failure without any address', async () => {
    state.fails = true;
    expect((await POST(formOf(base))).status).toBe(500);
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('dana@example.com');
  });
});
