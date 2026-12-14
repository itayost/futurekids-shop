import { UnsavedNotes } from '@/components/admin/UnsavedProvider';
import { PracticeBar } from '@/components/admin/whatsapp/PracticeBar';
import { WhatsappProvider } from '@/components/admin/whatsapp/WhatsappProvider';
import { WhatsappTabs } from '@/components/admin/whatsapp/WhatsappTabs';

export default function WhatsappLayout({ children }: { children: React.ReactNode }) {
  return (
    <WhatsappProvider>
      <WhatsappTabs />
      <PracticeBar />
      <UnsavedNotes />
      {children}
    </WhatsappProvider>
  );
}
