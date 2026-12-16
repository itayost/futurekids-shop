// WhatsApp marketing tables: popup subscribers, message templates, campaigns
// and their recipients. Idempotent. Needs the stage 1 tables to exist first.
// Run: node --env-file=.env.local scripts/create-whatsapp-marketing-tables.mjs
import { neon } from '@neondatabase/serverless';
import { MARKETING_SCHEMA } from './whatsapp-marketing-schema.mjs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
const sql = neon(url);

for (const statement of MARKETING_SCHEMA) {
  await sql.query(statement);
}

console.log('WhatsApp marketing tables ready');
