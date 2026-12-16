import type { GraphClient } from './graph';

export interface AccountStatus {
  displayPhoneNumber: string;
  status: string;
  qualityRating: string;
  dailyLimit: number | null;
}

interface PhoneNumberResponse {
  display_phone_number?: string;
  status?: string;
  quality_rating?: string;
  whatsapp_business_manager_messaging_limit?: string;
}

const FIELDS = [
  'display_phone_number',
  'status',
  'quality_rating',
  'whatsapp_business_manager_messaging_limit',
].join(',');

const TIER_PATTERN = /^TIER_(\d+)(K?)$/;
const THOUSAND = 1_000;

/** Meta's tier name as a number of people a day: TIER_250 is 250, TIER_10K is 10,000. */
export function parseMessagingLimit(tier: string | undefined): number | null {
  const match = tier ? TIER_PATTERN.exec(tier) : null;
  if (!match) return null;
  return Number(match[1]) * (match[2] === 'K' ? THOUSAND : 1);
}

export async function fetchAccountStatus(graph: GraphClient, phoneNumberId: string): Promise<AccountStatus> {
  const phone = await graph.request<PhoneNumberResponse>({
    action: 'account status',
    method: 'GET',
    path: `/${phoneNumberId}`,
    query: { fields: FIELDS },
  });
  return {
    displayPhoneNumber: phone.display_phone_number ?? '',
    status: phone.status ?? 'UNKNOWN',
    qualityRating: phone.quality_rating ?? 'UNKNOWN',
    dailyLimit: parseMessagingLimit(phone.whatsapp_business_manager_messaging_limit),
  };
}
