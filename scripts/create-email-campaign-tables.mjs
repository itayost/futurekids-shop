// Email campaign tables: campaigns, their recipients and the bounce list.
// Idempotent. Needs no other tables.
// Run: node --env-file=.env.local scripts/create-email-campaign-tables.mjs
import { neon } from '@neondatabase/serverless';
import { EMAIL_CAMPAIGN_SCHEMA } from './email-campaign-schema.mjs';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL not set');
const sql = neon(url);

for (const statement of EMAIL_CAMPAIGN_SCHEMA) {
  await sql.query(statement);
}

console.log('Email campaign tables ready');
