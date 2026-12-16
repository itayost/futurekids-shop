const DEFAULT_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 100;

export interface EmailCampaignConfig {
  dryRun: boolean;
  batchSize: number;
}

export function loadEmailCampaignConfig(
  env: Record<string, string | undefined> = process.env,
): EmailCampaignConfig {
  const raw = env.EMAIL_CAMPAIGN_BATCH_SIZE;
  const parsed = raw !== undefined && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : NaN;
  const batchSize =
    Number.isInteger(parsed) && parsed >= 1 && parsed <= MAX_BATCH_SIZE
      ? parsed
      : DEFAULT_BATCH_SIZE;
  return { dryRun: env.EMAIL_CAMPAIGN_DRY_RUN !== 'false', batchSize };
}
