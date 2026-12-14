// Adds the two dates the admin shipping screens keep on an order: when it went
// into a Chita file, and when it was marked as sent. Safe to run twice, and
// safe to run before the deploy that reads them.
//
// Usage: node --env-file=.env.local scripts/add-order-shipping-dates.mjs
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
const sql = neon(url);

await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS exported_at timestamptz`;
await sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at timestamptz`;

console.info('orders shipping dates ready');
