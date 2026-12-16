'use client';

import { PracticeNotice } from '../PracticeNotice';
import { useWhatsapp } from './WhatsappProvider';

export function PracticeBar() {
  const { server } = useWhatsapp();
  return <PracticeNotice text={server?.dryRun ? 'מצב תרגול: שום הודעה לא יוצאת ללקוחות' : null} />;
}
