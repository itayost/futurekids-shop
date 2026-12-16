'use client';

import { PracticeNotice } from '../PracticeNotice';
import { useEmails } from './EmailsProvider';

export function EmailsPracticeBar() {
  const { payload } = useEmails();
  return <PracticeNotice text={payload?.dryRun ? 'מצב תרגול: שום מייל לא יוצא ללקוחות' : null} />;
}
