'use client';

import { MessageScreen } from '@/components/admin/whatsapp/MessageScreen';
import { SendStep } from '@/components/admin/whatsapp/message/SendStep';
import { messagePath } from '@/lib/admin/path';

export default function SendPage() {
  return (
    <MessageScreen back={({ id }) => ({ href: messagePath(id), label: 'לבדיקה' })}>
      {(view) => <SendStep {...view} />}
    </MessageScreen>
  );
}
