import { fireEvent, render, screen, within } from '@testing-library/react';
import { AdminShell } from '@/components/admin/AdminShell';
import { fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import type { FakeWhatsapp } from '@/components/admin/whatsapp/testing';
import { isWhatsappPath } from '@/lib/admin/path';
import WhatsappLayout from './layout';
import EditMessagePage from './messages/[id]/edit/page';
import MessagePage from './messages/[id]/page';
import SendPage from './messages/[id]/send/page';
import NewMessagePage from './messages/new/page';
import MessagesPage from './messages/page';
import OverviewPage from './page';
import RemindersPage from './reminders/page';

// Test helpers only: the WhatsApp screens inside the admin frame, walking
// between them by the address. The test file itself mocks next/navigation.

// Outside the WhatsApp screens their frame is gone too.
function Area({ children }: { children: React.ReactNode }) {
  const path = usePath();
  return isWhatsappPath(path) ? <WhatsappLayout>{children}</WhatsappLayout> : <p>{path}</p>;
}

function Screens() {
  const path = usePath();
  if (path === '/admin/whatsapp') return <OverviewPage />;
  if (path === '/admin/whatsapp/messages') return <MessagesPage />;
  if (path === '/admin/whatsapp/reminders') return <RemindersPage />;
  if (path === '/admin/whatsapp/messages/new') return <NewMessagePage />;
  if (/^\/admin\/whatsapp\/messages\/\d+\/edit$/.test(path)) return <EditMessagePage />;
  if (/^\/admin\/whatsapp\/messages\/\d+$/.test(path)) return <MessagePage />;
  if (/^\/admin\/whatsapp\/messages\/\d+\/send$/.test(path)) return <SendPage />;
  return <p>{path}</p>;
}

export function openWhatsapp(whatsapp: FakeWhatsapp, path = '/admin/whatsapp', screens = <Screens />) {
  const server = fakeAdminServer([], { whatsapp });
  nav.go(path);
  render(
    <AdminShell>
      <Area>{screens}</Area>
    </AdminShell>
  );
  return server;
}

export const follow = (name: string | RegExp) => nav.go(screen.getByRole('link', { name }).getAttribute('href') ?? '');
export const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
export const section = (name: string) => within(screen.getByRole('region', { name }));
