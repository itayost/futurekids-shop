import { fireEvent, render, screen, within } from '@testing-library/react';
import { AdminShell } from '@/components/admin/AdminShell';
import { fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import type { FakeWhatsapp } from '@/components/admin/whatsapp/testing';
import WhatsappLayout from './layout';
import MessagesPage from './messages/page';
import OverviewPage from './page';
import RemindersPage from './reminders/page';

// Test helpers only: the WhatsApp screens inside the admin frame, walking
// between them by the address. The test file itself mocks next/navigation.

function Screens() {
  const path = usePath();
  if (path === '/admin/whatsapp') return <OverviewPage />;
  if (path === '/admin/whatsapp/messages') return <MessagesPage />;
  if (path === '/admin/whatsapp/reminders') return <RemindersPage />;
  return <p>{path}</p>;
}

export function openWhatsapp(whatsapp: FakeWhatsapp, path = '/admin/whatsapp') {
  const server = fakeAdminServer([], { whatsapp });
  nav.go(path);
  render(
    <AdminShell>
      <WhatsappLayout>
        <Screens />
      </WhatsappLayout>
    </AdminShell>
  );
  return server;
}

export const follow = (name: string | RegExp) => nav.go(screen.getByRole('link', { name }).getAttribute('href') ?? '');
export const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
export const section = (name: string) => within(screen.getByRole('region', { name }));
