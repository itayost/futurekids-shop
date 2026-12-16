import { render, screen, within } from '@testing-library/react';
import { AdminShell } from '@/components/admin/AdminShell';
import type { FakeEmails } from '@/components/admin/emails/testing';
import { fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import { isEmailsPath } from '@/lib/admin/path';
import EmailPage from './[id]/page';
import CheckPage from './[id]/check/page';
import SendPage from './[id]/send/page';
import EmailsLayout from './layout';
import NewEmailPage from './new/page';
import EmailsPage from './page';

// Test helpers only: the email screens inside the admin frame. The test file
// itself mocks next/navigation.

function Area({ children }: { children: React.ReactNode }) {
  const path = usePath();
  return isEmailsPath(path) ? <EmailsLayout>{children}</EmailsLayout> : <p>{path}</p>;
}

function Screens() {
  const path = usePath();
  if (path === '/admin/emails') return <EmailsPage />;
  if (path === '/admin/emails/new') return <NewEmailPage />;
  if (/^\/admin\/emails\/\d+$/.test(path)) return <EmailPage />;
  if (/^\/admin\/emails\/\d+\/check$/.test(path)) return <CheckPage />;
  if (/^\/admin\/emails\/\d+\/send$/.test(path)) return <SendPage />;
  return <p>{path}</p>;
}

export function openEmails(emails: FakeEmails, path = '/admin/emails', screens = <Screens />) {
  const server = fakeAdminServer([], { emails });
  nav.go(path);
  render(
    <AdminShell>
      <Area>
        {screens}
      </Area>
    </AdminShell>
  );
  return server;
}

export const section = (name: string) => within(screen.getByRole('region', { name }));
