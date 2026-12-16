import { render, screen, within } from '@testing-library/react';
import { AdminShell } from '@/components/admin/AdminShell';
import type { FakeEmails } from '@/components/admin/emails/testing';
import { fakeAdminServer } from '@/components/admin/testing';
import { nav, usePath } from '@/components/admin/testing-nav';
import { isEmailsPath } from '@/lib/admin/path';
import EmailsLayout from './layout';
import EmailsPage from './page';

// Test helpers only: the email screens inside the admin frame. The test file
// itself mocks next/navigation.

function Area({ children }: { children: React.ReactNode }) {
  const path = usePath();
  return isEmailsPath(path) ? <EmailsLayout>{children}</EmailsLayout> : <p>{path}</p>;
}

function Screens() {
  const path = usePath();
  return path === '/admin/emails' ? <EmailsPage /> : <p>{path}</p>;
}

export function openEmails(emails: FakeEmails, path = '/admin/emails') {
  const server = fakeAdminServer([], { emails });
  nav.go(path);
  render(
    <AdminShell>
      <Area>
        <Screens />
      </Area>
    </AdminShell>
  );
  return server;
}

export const section = (name: string) => within(screen.getByRole('region', { name }));
