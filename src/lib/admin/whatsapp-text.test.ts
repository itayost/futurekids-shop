import { describe, expect, test } from 'vitest';
import { aMessage, aSend } from '@/components/admin/whatsapp/testing';
import { MANUAL_PAUSE_NOTE, NOT_SENT_NOTE, PAYMENT_NOTE, UNKNOWN_OUTCOME_NOTE } from '@/lib/wa-marketing/message-notes';
import type { SequenceRow } from '@/lib/cart-sequence/admin-types';
import {
  alreadyGotText,
  charsLeftText,
  durationText,
  finishEarlyText,
  firstLine,
  listLine,
  messageName,
  othersOf,
  peopleLeftText,
  peopleStillWait,
  refusalText,
  reminderText,
  remindersSummary,
  sendingTitle,
  stoppedReason,
  toPeople,
  waitingText,
} from './whatsapp-text';

// 14.12.2026, 12:00 in Israel.
const NOW = new Date('2026-12-14T10:00:00.000Z');

test('a message without a name still has something to call it by', () => {
  expect(messageName(aMessage(1))).toBe('ספר החידות');
  expect(messageName(aMessage(1, { title: '  ' }))).toBe('הודעה בלי שם');
});

test('people, to whom', () => {
  expect(toPeople(1)).toBe('לאדם אחד');
  expect(toPeople(128)).toBe('ל-128 אנשים');
});

test('the first line of a message, as a customer reads it', () => {
  expect(firstLine(aMessage(1))).toBe('היי דנה, יש ספר חדש');
  expect(firstLine(aMessage(1, { body: '\n\nשורה' }))).toBe('שורה');
});

describe('listLine', () => {
  const line = (over: Parameters<typeof aMessage>[1], campaigns: ReturnType<typeof aSend>[] = [], dryRun = false) =>
    listLine(aMessage(1, over), { campaigns, dryRun }, NOW);

  test.each([
    ['אושרה. אפשר לבדוק ולשלוח', { status: 'approved' }],
    ['Meta דחתה. צריך לתקן', { status: 'rejected' }],
    ['Meta הפסיקה לאפשר אותה. צריך לתקן', { status: 'unavailable' }],
    ['נשלחה לאישור היום, 10:20', { status: 'pending' }],
    ['לא ברור אם הגיעה ל-Meta', { status: 'draft', statusNote: UNKNOWN_OUTCOME_NOTE }],
    ['נשמרה אתמול, 21:05, עוד לא נשלחה לאישור', { status: 'draft', updatedAt: '2026-12-13T19:05:00.000Z' }],
    ['Meta לא קיבלה אותה. צריך לתקן', { status: 'draft', statusNote: 'הטקסט מפר את המדיניות' }],
    ['לא הגיעה ל-Meta. אפשר לשלוח שוב', { status: 'draft', statusNote: NOT_SENT_NOTE }],
  ] as const)('%s', (text, over) => {
    expect(line(over)).toBe(text);
  });

  test('a message that was sent', () => {
    expect(line({}, [aSend(5, 1, { counts: { sent: 84, waiting: 44 } })])).toBe('בשליחה: 84 מתוך 128');
    expect(line({}, [aSend(5, 1, { status: 'paused', counts: { sent: 84, waiting: 44 } })])).toBe('השליחה נעצרה. 44 אנשים מחכים');
    expect(line({}, [aSend(5, 1, { status: 'paused', counts: { sent: 84, waiting: 1 } })])).toBe('השליחה נעצרה. אדם אחד מחכה');
    const done = aSend(5, 1, { status: 'done', finishedAt: '2026-12-06T10:00:00.000Z', counts: { sent: 97 } });
    expect(line({}, [done])).toBe('6.12, הגיעה ל-97 אנשים');
    expect(line({}, [{ ...done, dryRun: true }], true)).toBe('תרגול, 6.12. לא יצאה ללקוחות');
  });
});

describe('refusalText', () => {
  test('says the reasons Meta gives in Hebrew', () => {
    expect(refusalText({ status: 'rejected', statusNote: 'PROMOTIONAL' })).toBe('התוכן שיווקי מדי.');
    expect(refusalText({ status: 'rejected', statusNote: 'NONE' })).toBe('Meta לא אמרה למה.');
    expect(refusalText({ status: 'rejected', statusNote: '' })).toBe('Meta לא אמרה למה.');
    expect(refusalText({ status: 'rejected', statusNote: 'BRAND_NEW' })).toBe('הסיבה ש-Meta נתנה: BRAND_NEW');
    expect(refusalText({ status: 'unavailable', statusNote: 'PAUSED' })).toBe('Meta השהתה אותה, בדרך כלל אחרי שאנשים סימנו אותה כלא רצויה.');
    expect(refusalText({ status: 'unavailable', statusNote: 'Meta כבר לא מציגה את ההודעה.' })).toBe('Meta כבר לא מציגה את ההודעה.');
  });
});

describe('a send', () => {
  test('how far it got', () => {
    expect(sendingTitle(aSend(1, 1, { counts: { sent: 84, waiting: 44 } }))).toBe('84 מתוך 128 כבר קיבלו');
    expect(sendingTitle(aSend(1, 1, { dryRun: true, counts: { trial: 84, waiting: 44 } }))).toBe('תרגול: 84 מתוך 128');
  });

  test('why it stopped, as the owner would say it', () => {
    expect(stoppedReason(aSend(1, 1, { note: PAYMENT_NOTE }))).toBe('Meta לא קיבלה את התשלום.');
    expect(stoppedReason(aSend(1, 1, { note: MANUAL_PAUSE_NOTE }))).toBe('עצרת את השליחה.');
    expect(stoppedReason(aSend(1, 1, { note: 'Meta עצרה את השליחה (קוד 368).' }))).toBe('Meta עצרה את השליחה (קוד 368).');
  });

  test('who will not get it twice', () => {
    expect(alreadyGotText(aSend(1, 1, { counts: { sent: 84 } }))).toBe('84 אנשים כבר קיבלו, והם לא יקבלו שוב.');
    expect(alreadyGotText(aSend(1, 1, { counts: { sent: 1 } }))).toBe('אדם אחד כבר קיבל, ולא יקבל שוב.');
    expect(alreadyGotText(aSend(1, 1))).toBe('עוד אף אחד לא קיבל.');
    expect(alreadyGotText(aSend(1, 1, { dryRun: true, counts: { trial: 84 } }))).toBe('זה תרגול: אף אחד לא קיבל.');
  });
});

test('why a send waits', () => {
  expect(waitingText('quiet')).toBe('עכשיו שעות שקט. השליחה תמשיך לבד כשהן ייגמרו.');
  expect(waitingText('cap')).toBe('המכסה של היממה נגמרה. השליחה תמשיך לבד כשיתפנה מקום.');
});

test('how long a send takes', () => {
  const server = { dailyCap: 200, capLeft: 200, sendsPerMinute: 30 };
  expect(durationText(128, server)).toBe('בערך 5 דקות');
  expect(durationText(20, server)).toBe('בערך דקה');
  expect(durationText(600, server)).toBe('בערך 3 ימים');
  expect(durationText(250, server)).toBe('בערך יומיים');
});

test('characters that are left, or too many', () => {
  expect(charsLeftText(906)).toBe('נשארו 906 תווים');
  expect(charsLeftText(1)).toBe('נשאר תו אחד');
  expect(charsLeftText(0)).toBe('לא נשארו תווים');
  expect(charsLeftText(-12)).toBe('12 תווים יותר מדי');
  expect(charsLeftText(-1)).toBe('תו אחד יותר מדי');
});

describe('reminders', () => {
  const row = (over: Partial<SequenceRow>): SequenceRow => ({
    id: 1,
    createdAt: '2026-12-14T09:38:00.000Z',
    firstName: 'נועם',
    phone: '+972500000034',
    email: '',
    status: 'active',
    steps: [],
    convertedAt: null,
    nextDueAt: null,
    ...over,
  });
  const sent = [{ step: 1, status: 'sent', sentAt: '2026-12-14T09:00:00.000Z' }];
  const practised = [{ step: 1, status: 'dry_run', sentAt: '2026-12-14T09:00:00.000Z' }];

  test.each([
    ['תישלח היום, 12:08', { nextDueAt: '2026-12-14T10:08:00.000Z' }],
    ['תישלח מחר, 8:00', { nextDueAt: '2026-12-15T06:00:00.000Z' }],
    ['תישלח בדקות הקרובות', { nextDueAt: '2026-12-14T09:59:00.000Z' }],
    ['נשלחה, וההזמנה הושלמה', { status: 'converted', steps: sent, convertedAt: '2026-12-14T09:30:00.000Z' }],
    ['ההזמנה הושלמה לפני התזכורת', { status: 'converted', convertedAt: '2026-12-14T09:30:00.000Z' }],
    ['ההזמנה הושלמה לפני התזכורת', { status: 'converted', steps: practised, convertedAt: '2026-12-14T09:30:00.000Z' }],
    ['נשלחה היום, 11:00', { status: 'done', steps: sent }],
    ['תרגול, לא יצאה', { status: 'done', steps: practised }],
    ['לא ברור אם הגיעה', { status: 'done', steps: [{ step: 1, status: 'failed', sentAt: null }] }],
    ['הוסרו מהרשימה', { status: 'opted_out' }],
    ['לא נשלחה: עבר יותר מדי זמן', { status: 'expired' }],
    ['השליחה לא הצליחה', { status: 'failed' }],
    ['בוטלה', { status: 'cancelled' }],
  ] as const)('%s', (text, over) => {
    expect(reminderText(row(over as Partial<SequenceRow>), NOW).text).toBe(text);
  });

  test('sums up the last 30 days', () => {
    expect(remindersSummary({ started: 9, sent: 6, recovered: 2 })).toBe('6 תזכורות נשלחו, ו-2 הזמנות הושלמו אחריהן.');
    expect(remindersSummary({ started: 1, sent: 1, recovered: 1 })).toBe('תזכורת אחת נשלחה, והזמנה אחת הושלמה אחריה.');
    expect(remindersSummary({ started: 4, sent: 3, recovered: 0 })).toBe('3 תזכורות נשלחו.');
    expect(remindersSummary({ started: 4, sent: 0, recovered: 0 })).toBe('עוד לא נשלחו תזכורות.');
  });
});

describe('a send that goes out', () => {
  const speed = { dailyCap: 200, capLeft: 200, sendsPerMinute: 30 };
  const left = (waiting: number) => peopleLeftText(aSend(1, 1, { counts: { waiting } }), speed);

  test('who is left, and for how long', () => {
    expect(left(44)).toBe('נשארו 44 אנשים, עוד בערך שתי דקות.');
    expect(left(1)).toBe('נשאר אדם אחד, עוד בערך דקה.');
    expect(left(0)).toBe('כולם כבר עברו, עוד רגע זה מסתיים.');
  });

  test('who still waits when it stopped', () => {
    expect(peopleStillWait(44)).toBe('44 אנשים עוד מחכים');
    expect(peopleStillWait(1)).toBe('אדם אחד עוד מחכה');
    expect(finishEarlyText(44)).toBe('לסיים בלי לשלוח ל-44 שנשארו');
    expect(finishEarlyText(1)).toBe('לסיים בלי לשלוח לאדם האחד שנשאר');
  });

  test('what became of those who did not get it', () => {
    const { title, rows } = othersOf(aSend(1, 1, { counts: { sent: 121, failed: 3, unknown: 2, skipped: 1, cancelled: 4 } }));
    expect(title).toBe('מה עם 10 האחרים');
    expect(rows.map(({ count, title: what }) => [count, what])).toEqual([
      [3, 'לא הגיעה'],
      [2, 'לא ברור אם הגיעה'],
      [1, 'הסירו את עצמם בזמן השליחה'],
      [4, 'לא נשלח אליהם כלום'],
    ]);
    expect(othersOf(aSend(1, 1, { counts: { sent: 5, failed: 1 } })).title).toBe('מה עם האדם הנוסף');
    expect(othersOf(aSend(1, 1, { counts: { sent: 5 } })).rows).toEqual([]);
  });
});
