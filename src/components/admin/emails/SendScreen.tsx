'use client';

import Link from 'next/link';
import { emailCheckPath, EMAILS_PATH } from '@/lib/admin/path';
import { LoadNotice } from '../LoadNotice';
import { NOTE, SECOND } from '../styles';
import { EmailStepScreen } from './EmailStepScreen';
import { useEmails } from './EmailsProvider';
import { SendForm } from './SendForm';

// The send screen: finds the counts on the list, and opens the question only
// for what she checked.
export function SendScreen() {
  const { payload, loadFailed, reload } = useEmails();

  return (
    <EmailStepScreen
      back={(email) => ({ href: email ? emailCheckPath(email.id) : EMAILS_PATH, label: 'לבדיקה' })}
      sentText="המייל הזה כבר יצא."
    >
      {({ email }) => {
        if (!payload) {
          return <LoadNotice what="מספר האנשים" isLoaded={false} failed={loadFailed} onRetry={() => void reload()} />;
        }
        // A practice sends nothing, so it needs no test.
        if (!payload.dryRun && email.testedRevision !== email.revision) {
          return (
            <>
              <p className={NOTE}>את הנוסח הזה עוד לא בדקת אצלך.</p>
              <Link href={emailCheckPath(email.id)} className={SECOND}>
                לבדיקה אצלי
              </Link>
            </>
          );
        }
        return <SendForm email={email} payload={payload} />;
      }}
    </EmailStepScreen>
  );
}
