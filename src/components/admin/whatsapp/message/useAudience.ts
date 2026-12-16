import { useCallback } from 'react';
import { fetchAudience } from '@/lib/admin/whatsapp-api';
import { useLoaded } from '../../useLoaded';

// How many people the message would reach now.
export function useAudience(messageId: number) {
  return useLoaded(useCallback(() => fetchAudience(messageId), [messageId]));
}
