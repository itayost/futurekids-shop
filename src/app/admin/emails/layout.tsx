import { EmailsPracticeBar } from '@/components/admin/emails/EmailsPracticeBar';
import { EmailsProvider } from '@/components/admin/emails/EmailsProvider';

export default function EmailsLayout({ children }: { children: React.ReactNode }) {
  return (
    <EmailsProvider>
      <EmailsPracticeBar />
      {children}
    </EmailsProvider>
  );
}
