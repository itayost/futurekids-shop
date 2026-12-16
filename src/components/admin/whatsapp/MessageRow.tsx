import { editMessagePath, messagePath } from '@/lib/admin/path';
import { stageOf, type SendingState } from '@/lib/admin/whatsapp';
import { listLine, messageName } from '@/lib/admin/whatsapp-text';
import type { MarketingMessage } from '@/lib/wa-marketing/types';
import { Row } from './Row';
import { StatusLine, TONE_OF } from './StatusLine';
import { Thumb } from './Thumb';

export function MessageRow({ message, state, now }: { message: MarketingMessage; state: SendingState; now: Date }) {
  const stage = stageOf(message, state);
  return (
    <Row
      lead={<Thumb message={message} />}
      title={messageName(message)}
      more={<StatusLine tone={TONE_OF[stage]}>{listLine(message, state, now)}</StatusLine>}
      href={stage === 'draft' ? editMessagePath(message.id) : messagePath(message.id)}
    />
  );
}
