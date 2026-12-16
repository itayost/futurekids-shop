import type { EmailCampaign, EmailContent } from '@/lib/email-campaigns/types';
import { newEditor, type Picture } from '../whatsapp/editor/work';

export type EmailText = Omit<EmailContent, 'imageUrl'>;

export const EMPTY_TEXT: EmailText = {
  name: '',
  subject: '',
  preheader: '',
  headline: '',
  body: '',
  buttonLabel: '',
  buttonUrl: '',
};

// All there is to an email that is being written.
export interface EmailWork {
  // The draft on the server, and which text of it this one comes after. Both
  // null until it was kept once.
  id: number | null;
  revision: number | null;
  // What the server knows this screen by. Made once when the screen opens.
  editor: string;
  text: EmailText;
  // A file that has not gone up yet, or { from } for the picture the draft holds.
  picture: Picture | null;
}

export const blankWork = (): EmailWork => ({ id: null, revision: null, editor: newEditor(), text: EMPTY_TEXT, picture: null });

export function workOf({ id, revision, content }: EmailCampaign): EmailWork {
  const { imageUrl, ...text } = content;
  return { id, revision, editor: newEditor(), text, picture: imageUrl ? { url: imageUrl, source: { from: id } } : null };
}

/** The email as the check and the preview take it. */
export const contentOf = ({ text, picture }: Pick<EmailWork, 'text' | 'picture'>): EmailContent => ({
  ...text,
  imageUrl: picture?.url ?? null,
});

// The address of a file that did not go up ended with the screen that showed it.
export function reopened(work: EmailWork): EmailWork {
  const { picture } = work;
  if (!picture || !('file' in picture.source)) return work;
  return { ...work, picture: { ...picture, url: URL.createObjectURL(picture.source.file) } };
}

/** What the server takes: the text, and the picture as a new file or as the one it holds. */
export function formOf({ id, revision, editor, text, picture }: EmailWork): FormData {
  const form = new FormData();
  form.set('id', String(id ?? ''));
  form.set('revision', String(revision ?? ''));
  form.set('editor', editor);
  for (const [name, value] of Object.entries(text)) form.set(name, value);
  if (picture && 'file' in picture.source) form.set('image', picture.source.file);
  else if (picture) form.set('keepImage', '1');
  return form;
}
