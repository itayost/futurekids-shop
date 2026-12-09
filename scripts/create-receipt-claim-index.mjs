// One iCount receipt confirms one order. A confirmed order stores its receipt
// as orders.icount_doc_id = '<doctype>:<docnum>' (see payment-confirmation.ts),
// and this unique index refuses a second order claiming the same receipt, even
// when two confirmations run at the same moment. Built CONCURRENTLY so it
// never blocks checkout. Idempotent.
// Run: node --env-file=.env.local scripts/create-receipt-claim-index.mjs
import { neon } from '@neondatabase/serverless';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
const sql = neon(url);

console.log(`Database host: ${new URL(url).host}`);

const duplicates = await sql`
  SELECT icount_doc_id, COUNT(*)::int AS orders
  FROM orders
  WHERE icount_doc_id LIKE 'invrec:%'
  GROUP BY icount_doc_id
  HAVING COUNT(*) > 1
`;
if (duplicates.length > 0) {
  console.error(`Refusing: ${duplicates.length} receipt(s) already held by more than one order.`);
  process.exit(1);
}

await sql`
  CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS orders_claimed_receipt_unique
  ON orders (icount_doc_id)
  WHERE icount_doc_id LIKE 'invrec:%'
`;

const [index] = await sql`
  SELECT i.indisvalid AS valid
  FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
  WHERE c.relname = 'orders_claimed_receipt_unique'
`;
if (!index?.valid) {
  console.error('Index missing or invalid (an interrupted CONCURRENTLY build). Drop it and run again.');
  process.exit(1);
}

console.log('orders_claimed_receipt_unique ready');
