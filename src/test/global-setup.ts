import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import type { TestProject } from 'vitest/node';
import { MARKETING_SCHEMA } from '../../scripts/whatsapp-marketing-schema.mjs';
import { EMAIL_CAMPAIGN_SCHEMA } from '../../scripts/email-campaign-schema.mjs';
import { EXISTING_TABLES } from './pg';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Path of the dump of an empty database with every table, made once per run. */
    pgSnapshot: string;
  }
}

/** Builds the schema once and hands the tests a dump to start from. */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const directory = await mkdtemp(path.join(tmpdir(), 'pg-snapshot-'));
  const pg = new PGlite();
  await pg.waitReady;
  for (const statement of [...EXISTING_TABLES, ...MARKETING_SCHEMA, ...EMAIL_CAMPAIGN_SCHEMA]) await pg.exec(statement);
  const dump = await pg.dumpDataDir('none');
  await pg.close();

  const file = path.join(directory, 'snapshot.tar');
  await writeFile(file, Buffer.from(await dump.arrayBuffer()));
  project.provide('pgSnapshot', file);

  return async () => {
    await rm(directory, { recursive: true, force: true });
  };
}
