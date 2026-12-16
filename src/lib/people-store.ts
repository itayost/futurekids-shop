import { sql } from '@/lib/db';
import {
  mergePeople,
  type MemberRow,
  type OptOutRow,
  type Person,
  type RemovalReason,
  type SubscriberRow,
} from '@/lib/admin/people';

type Row = Record<string, unknown>;

const iso = (value: unknown) => new Date(value as string | Date).toISOString();
const isoOrNull = (value: unknown) => (value ? iso(value) : null);

// The club keeps an email and a first name. The phone, and a name that is
// missing, come from the latest order of that email.
const loadMembers = () => sql`
  WITH customers AS (
    SELECT LOWER(TRIM(email)) AS email,
           COUNT(*) FILTER (WHERE status IN ('PAID', 'SHIPPED', 'DELIVERED'))::int AS orders_count,
           (ARRAY_AGG(phone ORDER BY created_at DESC))[1] AS phone,
           (ARRAY_AGG(TRIM(CONCAT_WS(' ', first_name, last_name)) ORDER BY created_at DESC))[1] AS name
    FROM orders
    GROUP BY 1
  )
  SELECT m.id, m.email, m.created_at, m.unsubscribed_at,
         COALESCE(NULLIF(TRIM(m.first_name), ''), c.name, '') AS name,
         NULLIF(c.phone, '') AS phone,
         COALESCE(c.orders_count, 0) AS orders_count,
         mc.total AS cart_total, mc.updated_at AS cart_updated_at
  FROM club_members m
  LEFT JOIN customers c ON c.email = m.email
  LEFT JOIN member_carts mc ON mc.email = m.email
  ORDER BY m.created_at DESC
`;

// Numbers that left, with every name and email known for them.
const loadOptOuts = () => sql`
  WITH known AS (
    SELECT phone, LOWER(email) AS email, first_name AS name, created_at FROM wa_cart_sequences
    UNION ALL
    SELECT e.phone, e.email, s.first_name, e.created_at
    FROM wa_subscriber_emails e JOIN wa_subscribers s ON s.phone = e.phone
    UNION ALL
    SELECT '+972' || RIGHT(regexp_replace(phone, '[^0-9]', '', 'g'), 9), LOWER(TRIM(email)),
           TRIM(CONCAT_WS(' ', first_name, last_name)), created_at
    FROM orders
  )
  SELECT w.phone, w.reason, w.opted_out_at,
         COALESCE((ARRAY_AGG(k.name ORDER BY k.created_at DESC) FILTER (WHERE k.name <> ''))[1], '') AS name,
         COALESCE(ARRAY_AGG(DISTINCT k.email) FILTER (WHERE k.email <> ''), '{}') AS emails
  FROM wa_opt_outs w
  LEFT JOIN known k ON k.phone = w.phone
  GROUP BY w.phone, w.reason, w.opted_out_at
`;

// Everyone a new message would reach: the same people as countSubscribers. The
// id goes into an address, so it is made of the moment they joined and not of
// the number.
const loadSubscribers = () => sql`
  SELECT 'wa-' || TO_CHAR(s.created_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS') AS id,
         s.phone, LOWER(s.email) AS email, s.first_name AS name, s.created_at
  FROM wa_subscribers s
  WHERE NOT EXISTS (SELECT 1 FROM wa_opt_outs o WHERE o.phone = s.phone)
  ORDER BY s.consented_at DESC
`;

const toMember = (row: Row): MemberRow => ({
  id: String(row.id),
  email: row.email as string,
  name: row.name as string,
  phone: (row.phone as string | null) ?? null,
  created_at: iso(row.created_at),
  unsubscribed_at: isoOrNull(row.unsubscribed_at),
  cart_total: row.cart_total === null ? null : Number(row.cart_total),
  cart_updated_at: isoOrNull(row.cart_updated_at),
  orders_count: Number(row.orders_count),
});

const toOptOut = (row: Row): OptOutRow => ({
  phone: row.phone as string,
  reason: row.reason as RemovalReason,
  opted_out_at: iso(row.opted_out_at),
  name: row.name as string,
  emails: row.emails as string[],
});

const toSubscriber = (row: Row): SubscriberRow => ({
  id: row.id as string,
  phone: row.phone as string,
  email: row.email as string,
  name: row.name as string,
  created_at: iso(row.created_at),
});

export async function loadPeople(): Promise<Person[]> {
  const [members, optOuts, subscribers] = await Promise.all([loadMembers(), loadOptOuts(), loadSubscribers()]);
  return mergePeople(members.map(toMember), optOuts.map(toOptOut), subscribers.map(toSubscriber));
}
