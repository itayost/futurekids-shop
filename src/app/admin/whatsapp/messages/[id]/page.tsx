'use client';

import { MessageScreen } from '@/components/admin/whatsapp/MessageScreen';
import { MessageSteps } from '@/components/admin/whatsapp/message/MessageSteps';

export default function MessagePage() {
  return <MessageScreen>{(view) => <MessageSteps {...view} />}</MessageScreen>;
}
