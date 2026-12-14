import { changeSend, type SendChange } from '@/lib/admin/whatsapp-api';
import type { CampaignRow } from '@/lib/wa-marketing/types';
import { useAction } from '../../useAction';
import { useWhatsapp } from '../WhatsappProvider';

// Stops a send, goes on with it, or ends it. Whatever came of it, what is
// shown next is what the server says now.
export function useSendChange({ id }: CampaignRow) {
  const { guarded, reload } = useWhatsapp();
  const { busy, failed, run } = useAction();
  const change = (action: SendChange) =>
    run(async () => {
      try {
        await guarded(changeSend(id, action));
      } finally {
        await reload();
      }
    });
  return { busy, failed, change };
}
