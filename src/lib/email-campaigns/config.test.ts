import { describe, expect, it } from 'vitest';
import { loadEmailCampaignConfig } from './config';

describe('loadEmailCampaignConfig', () => {
  it('defaults to dry run with a batch of 100', () => {
    expect(loadEmailCampaignConfig({})).toEqual({ dryRun: true, batchSize: 100 });
  });
  it('turns dry run off only for exactly "false", and accepts a batch size', () => {
    expect(
      loadEmailCampaignConfig({ EMAIL_CAMPAIGN_DRY_RUN: 'false', EMAIL_CAMPAIGN_BATCH_SIZE: '40' }),
    ).toEqual({ dryRun: false, batchSize: 40 });
  });
  it('keeps dry run on for other spellings and falls back on an out-of-range batch', () => {
    expect(
      loadEmailCampaignConfig({ EMAIL_CAMPAIGN_DRY_RUN: 'FALSE', EMAIL_CAMPAIGN_BATCH_SIZE: '500' }),
    ).toEqual({ dryRun: true, batchSize: 100 });
  });
  it.each(['0', '-5', 'abc', '', '1.5'])('falls back to 100 for batch size %j', (value) => {
    expect(loadEmailCampaignConfig({ EMAIL_CAMPAIGN_BATCH_SIZE: value }).batchSize).toBe(100);
  });
});
