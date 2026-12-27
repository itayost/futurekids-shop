import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { addPeople, compare, firstNameOf, parseCsv, readPeople } from './import-club-members.mjs';

const db: { current: null | Awaited<ReturnType<typeof import('@/test/pg').createTestDb>> } = { current: null };

describe('parseCsv', () => {
  it('reads quoted cells with commas, doubled quotes and Windows line ends', () => {
    expect(parseCsv('"כהן, דנה",a@x.test\r\n"ד""ר לוי",b@x.test')).toEqual([
      ['כהן, דנה', 'a@x.test'],
      ['ד"ר לוי', 'b@x.test'],
    ]);
  });

  it('reads a quoted first cell after the byte order mark that Excel writes', () => {
    expect(parseCsv('\ufeff"כהן, דנה",a@x.test')).toEqual([['כהן, דנה', 'a@x.test']]);
  });
});

describe('firstNameOf', () => {
  it('takes the first word, without a title or invisible direction marks', () => {
    expect(firstNameOf('דנה כהן')).toBe('דנה');
    expect(firstNameOf('\u202bדנה כהן\u202c\u200e')).toBe('דנה');
    expect(firstNameOf('ד"ר דנה כהן')).toBe('דנה');
    expect(firstNameOf("דר' דנה כהן")).toBe('דנה');
  });

  it('gives nothing when the word cannot greet a person', () => {
    for (const name of ['', '  ', 'ד כהן', 'user123', 'dana@x.test', undefined]) expect(firstNameOf(name)).toBeNull();
  });
});

describe('readPeople', () => {
  it('lowercases, removes repeats and keeps the name one of them has', () => {
    const { people, skipped } = readPeople('שם,מייל\n,Dana@X.test\nדנה כהן, dana@x.test \nרון לוי,ron@x.test\n');
    expect(people).toEqual([
      { email: 'dana@x.test', firstName: 'דנה' },
      { email: 'ron@x.test', firstName: 'רון' },
    ]);
    expect(skipped.repeated).toBe(1);
  });

  it('skips addresses that can only bounce, and corrects none', () => {
    const { people, skipped } = readPeople('א ב,a@gmail.con\nא ב,b@gmial.com\nא ב,c@x.ci.il\nא ב,not an@address\nא ב,d@gmail.com');
    expect(people.map((p) => p.email)).toEqual(['d@gmail.com']);
    expect(skipped).toEqual({ invalid: 1, broken: { 'gmail.con': 1, 'gmial.com': 1, 'x.ci.il': 1 }, repeated: 0 });
  });
});

describe('the club table', () => {
  const sql = ((...args: Parameters<NonNullable<typeof db.current>['sql']>) => db.current!.sql(...args)) as NonNullable<
    typeof db.current
  >['sql'];
  const person = (email: string, firstName: string | null = null) => ({ email, firstName });

  beforeAll(async () => {
    const { createTestDb } = await import('@/test/pg');
    db.current = await createTestDb();
  });
  beforeEach(async () => {
    await db.current!.clear();
  });

  it('adds new people without owing them the welcome email', async () => {
    const { added, createdAt } = await addPeople(sql, [person('a@x.test', 'דנה'), person('b@x.test')]);
    expect(added).toBe(2);
    expect(createdAt).not.toBeNull();
    const rows = await sql`SELECT email, first_name FROM club_members WHERE created_at = ${createdAt}::timestamptz ORDER BY email`;
    expect(rows).toEqual([
      { email: 'a@x.test', first_name: 'דנה' },
      { email: 'b@x.test', first_name: null },
    ]);
    // The cron's own condition for an owed welcome.
    expect(await sql`SELECT 1 FROM club_members WHERE welcome_sent_at IS NULL`).toEqual([]);
  });

  it('never brings back someone who unsubscribed, and leaves members as they are', async () => {
    await sql`INSERT INTO club_members (email, first_name, unsubscribed_at) VALUES ('Gone@x.test', 'רון', now())`;
    await sql`INSERT INTO club_members (email, first_name) VALUES ('here@x.test', 'שיר')`;
    const people = [person('gone@x.test', 'אחר'), person('here@x.test', 'אחר'), person('new@x.test')];
    expect(await compare(sql, people)).toEqual({ fresh: 1, members: 1, refused: 1, bounced: 0 });
    expect((await addPeople(sql, people)).added).toBe(1);
    expect(await sql`SELECT email, first_name, unsubscribed_at IS NULL AS active FROM club_members ORDER BY email`).toEqual([
      { email: 'Gone@x.test', first_name: 'רון', active: false },
      { email: 'here@x.test', first_name: 'שיר', active: true },
      { email: 'new@x.test', first_name: null, active: true },
    ]);
  });

  it('adds nobody the second time', async () => {
    const people = [person('a@x.test'), person('b@x.test')];
    await addPeople(sql, people);
    expect(await addPeople(sql, people)).toEqual({ added: 0, createdAt: null });
  });

  it('counts the addresses that bounced before', async () => {
    await sql`INSERT INTO email_bounces (email, source) VALUES ('a@x.test', 'backfill')`;
    expect((await compare(sql, [person('a@x.test'), person('b@x.test')])).bounced).toBe(1);
  });
});
