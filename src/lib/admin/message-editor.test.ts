import { describe, expect, test } from 'vitest';
import { aMessage, aSend } from '@/components/admin/whatsapp/testing';
import { UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import { BUTTON_PLACES, editorStart, placeOf, problemsTitle } from './message-editor';
import type { SendingState } from './whatsapp';

const state = (over: Partial<SendingState> = {}): SendingState => ({ messages: [], campaigns: [], dryRun: false, ...over });
const picture = 'https://pictures.example/1.png';

describe('editorStart', () => {
  test('an empty message', () => {
    expect(editorStart(null, state())).toEqual({
      id: null,
      revision: null,
      fixesId: null,
      draft: { title: '', body: '', buttonLabel: '', buttonUrl: '' },
      picture: null,
      note: '',
    });
  });

  test('a draft goes on as itself, with what Meta said of it', () => {
    const draft = aMessage(4, { status: 'draft', statusNote: 'לא טוב', imageUrl: picture, fixesId: 2, button: null });
    expect(editorStart(draft, state({ messages: [draft] }))).toEqual({
      id: 4,
      revision: 1,
      fixesId: 2,
      draft: { title: draft.title, body: draft.body, buttonLabel: '', buttonUrl: '' },
      picture: { url: picture, from: 4 },
      note: 'לא טוב',
    });
  });

  test.each(['rejected', 'unavailable', 'approved'] as const)('a message that is %s gets a new one in its place', (status) => {
    const message = aMessage(2, { status, imageUrl: picture, statusNote: 'PROMOTIONAL' });
    expect(editorStart(message, state({ messages: [message] }))).toMatchObject({
      id: null,
      fixesId: 2,
      draft: { title: 'ספר החידות', buttonLabel: 'להציץ בספר' },
      picture: { url: picture, from: 2 },
      note: '',
    });
  });

  test('a fix that was started goes on, unless Meta may have it', () => {
    const message = aMessage(2, { status: 'rejected' });
    const started = aMessage(5, { status: 'draft', fixesId: 2, body: 'מתוקן' });
    expect(editorStart(message, state({ messages: [started, message] }))).toMatchObject({ id: 5, draft: { body: 'מתוקן' } });

    const unclear = { ...started, statusNote: UNKNOWN_OUTCOME_NOTE };
    expect(editorStart(message, state({ messages: [unclear, message] }))).toMatchObject({ id: null, fixesId: 2 });
  });

  test('a message Meta is looking at, or that was sent, is only copied', () => {
    const pending = aMessage(2, { status: 'pending' });
    expect(editorStart(pending, state({ messages: [pending] }))).toMatchObject({ id: null, fixesId: null, draft: { title: 'ספר החידות' } });
    const sent = aMessage(3);
    const campaigns = [aSend(9, 3, { status: 'done' })];
    expect(editorStart(sent, state({ messages: [sent], campaigns }))).toMatchObject({ id: null, fixesId: null });
  });

  test('a draft Meta may already have is not written over', () => {
    const unclear = aMessage(2, { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE });
    expect(editorStart(unclear, state({ messages: [unclear] }))).toBeNull();
  });
});

describe('where the button leads', () => {
  test('offers the home page and every book by its name', () => {
    expect(BUTTON_PLACES[0]).toEqual({ label: 'דף הבית', url: 'https://www.kidcode.org.il/' });
    expect(BUTTON_PLACES).toContainEqual({ label: 'חידה! לכל המשפחה', url: 'https://www.kidcode.org.il/riddles' });
    expect(BUTTON_PLACES).toContainEqual({ label: 'בינה מלאכותית לילדים', url: 'https://www.kidcode.org.il/products/ai' });
  });

  test('knows a place by its address', () => {
    expect(placeOf({ buttonLabel: '', buttonUrl: '' })).toBe('none');
    expect(placeOf({ buttonLabel: 'לספר', buttonUrl: 'https://www.kidcode.org.il/riddles' })).toBe('https://www.kidcode.org.il/riddles');
    expect(placeOf({ buttonLabel: '', buttonUrl: 'https://example.com' })).toBe('other');
    expect(placeOf({ buttonLabel: 'לספר', buttonUrl: '' })).toBe('other');
  });
});

test('counts the problems in words', () => {
  expect(problemsTitle(1)).toBe('דבר אחד לתקן לפני ששולחים לאישור. כל מה שכתבת נשמר.');
  expect(problemsTitle(2)).toBe('שני דברים לתקן לפני ששולחים לאישור. כל מה שכתבת נשמר.');
  expect(problemsTitle(3)).toBe('3 דברים לתקן לפני ששולחים לאישור. כל מה שכתבת נשמר.');
});
