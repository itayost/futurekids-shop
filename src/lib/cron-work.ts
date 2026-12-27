import { revalidateTag, unstable_cache } from 'next/cache';
import { sql } from '@/lib/db';

/*
 * The every-minute jobs are idle most of the day, and a query a minute never
 * lets the database sleep: that is what used up its monthly compute. So each
 * job first asks here, and the answer comes from Next's cache, not from the
 * database, until something changes.
 */

export type CronJob = 'cart-sequences' | 'whatsapp-campaigns' | 'email-campaigns';

const HOUR_MS = 60 * 60_000;
const HOUR_SECONDS = 60 * 60;
const DUE_NOW = 0;

/** When the job next has something to do, in epoch milliseconds, or null for nothing. */
const LOOK: Record<CronJob, () => Promise<number | null>> = {
  async 'cart-sequences'() {
    const rows = await sql`SELECT min(next_due_at) AS next FROM wa_cart_sequences WHERE status = 'active'`;
    return rows[0]?.next ? new Date(rows[0].next).getTime() : null;
  },

  // Besides a running campaign: people a run left in sending, and people who
  // came back to the queue of a campaign that had just been ended.
  async 'whatsapp-campaigns'() {
    const rows = await sql`
      SELECT EXISTS (SELECT 1 FROM campaigns WHERE status = 'sending')
          OR EXISTS (
            SELECT 1 FROM campaign_recipients r JOIN campaigns c ON c.id = r.campaign_id
            WHERE r.status = 'sending' OR (r.status = 'queued' AND c.status = 'done')) AS waiting`;
    return rows[0]?.waiting ? DUE_NOW : null;
  },

  async 'email-campaigns'() {
    const rows = await sql`
      SELECT EXISTS (SELECT 1 FROM email_campaigns WHERE status = 'sending')
          OR EXISTS (SELECT 1 FROM email_campaign_recipients WHERE status = 'sending') AS waiting`;
    return rows[0]?.waiting ? DUE_NOW : null;
  },
};

const tagOf = (job: CronJob) => `cron-work:${job}`;

/**
 * Whether the job has something to do now. The hour is part of the cache key, so
 * the first run of every hour looks in the database whatever the cache says: work
 * whose workChanged() was missed waits an hour at most.
 */
export async function hasWork(job: CronJob, now: Date): Promise<boolean> {
  const hour = Math.floor(now.getTime() / HOUR_MS);
  const look = unstable_cache(LOOK[job], ['cron-work', job, String(hour)], {
    tags: [tagOf(job)],
    revalidate: HOUR_SECONDS,
  });
  const next = await look();
  return next !== null && next <= now.getTime();
}

/**
 * Call after anything that gives a job work, and after a run that did some, so
 * its next run looks again. Never throws: what was saved is saved, and the
 * hourly look covers a miss.
 */
export function workChanged(job: CronJob): void {
  try {
    revalidateTag(tagOf(job), { expire: 0 });
  } catch (error) {
    console.error(`cron work: ${job} not marked as changed:`, error instanceof Error ? error.message : error);
  }
}
