import type { EditorStart } from '@/lib/admin/message-editor';
import type { MessageDraft } from '@/lib/wa-marketing/compose';
import type { MarketingMessage } from '@/lib/wa-marketing/types';

// The picture as it is shown, and where the server finds it: a file that has
// not gone up yet, or the message that holds it.
export interface Picture {
  url: string;
  source: { file: File } | { from: number };
}

// All there is to a message that is being written.
export interface Work {
  // The draft on the server, and which text of it this one comes after. Both
  // null until it was kept once.
  id: number | null;
  revision: number | null;
  // What the server knows this screen by: a save whose answer was lost can be
  // repeated, and a save of another screen is not written over.
  editor: string;
  fixesId: number | null;
  draft: MessageDraft;
  picture: Picture | null;
}

export const newEditor = () => crypto.randomUUID();

export const workFrom = ({ id, revision, fixesId, draft, picture }: EditorStart): Work => ({
  id,
  revision,
  editor: newEditor(),
  fixesId,
  draft,
  picture: picture && { url: picture.url, source: { from: picture.from } },
});

// The address of a file that did not go up ended with the screen that showed it.
export function reopened(work: Work): Work {
  const { picture } = work;
  if (!picture || !('file' in picture.source)) return work;
  return { ...work, picture: { ...picture, url: URL.createObjectURL(picture.source.file) } };
}

// The draft as the list will have it.
export function asMessage(id: number, { revision, fixesId, draft, picture }: Work): MarketingMessage {
  const now = new Date().toISOString();
  const { title, body, buttonLabel: label, buttonUrl: url } = draft;
  return {
    id,
    name: '',
    title,
    body,
    imageUrl: picture && 'from' in picture.source ? picture.url : null,
    button: label || url ? { label, url } : null,
    status: 'draft',
    statusNote: '',
    fixesId,
    revision: revision ?? 0,
    createdAt: now,
    updatedAt: now,
  };
}
