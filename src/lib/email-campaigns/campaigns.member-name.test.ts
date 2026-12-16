import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', async () => {
  const helpers = await import('./campaigns.test-helpers');
  return { sql: helpers.sql };
});

import { memberFirstName } from './campaigns';
import { addMember, sql, useEmailDb } from './campaigns.test-helpers';

describe('memberFirstName', () => {
  useEmailDb();

  it('returns an empty string when the address is not a member', async () => {
    expect(await memberFirstName('nobody@example.com')).toBe('');
  });

  it('finds the member whatever the case and spaces of the address', async () => {
    await addMember('dana@example.com', 'דנה');
    expect(await memberFirstName('  Dana@Example.com ')).toBe('דנה');
  });

  it('prefers the row with a name over an older row without one', async () => {
    await sql`INSERT INTO club_members (email, first_name, created_at) VALUES ('dana@example.com', '', '2026-01-01')`;
    await sql`INSERT INTO club_members (email, first_name, created_at) VALUES (' Dana@example.com', 'דנה', '2026-02-01')`;
    expect(await memberFirstName('dana@example.com')).toBe('דנה');
  });

  it('takes the oldest row when several have a name', async () => {
    await sql`INSERT INTO club_members (email, first_name, created_at) VALUES ('dana@example.com', 'ותיקה', '2026-01-01')`;
    await sql`INSERT INTO club_members (email, first_name, created_at) VALUES (' Dana@example.com', 'חדשה', '2026-02-01')`;
    expect(await memberFirstName('dana@example.com')).toBe('ותיקה');
  });
});
