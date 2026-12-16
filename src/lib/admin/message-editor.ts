import { books, productHref, riddlesBook } from '@/lib/products';
import type { MessageDraft } from '@/lib/wa-marketing/compose';
import { isOpenDraft, type MarketingMessage } from '@/lib/wa-marketing/types';
import { stageOf, type SendingState } from './whatsapp';

/** What the editor opens with. */
export interface EditorStart {
  /** The draft that is being written, once it was kept, and which text of it. */
  id: number | null;
  revision: number | null;
  /** The message this one comes instead of. */
  fixesId: number | null;
  draft: MessageDraft;
  /** The picture, and the message that holds it. */
  picture: { url: string; from: number } | null;
  /** Why Meta did not take this draft when it was sent. */
  note: string;
}

const EMPTY: MessageDraft = { title: '', body: '', buttonLabel: '', buttonUrl: '' };

const draftOf = ({ title, body, button }: MarketingMessage): MessageDraft => ({
  title,
  body,
  buttonLabel: button?.label ?? '',
  buttonUrl: button?.url ?? '',
});

const pictureOf = ({ id, imageUrl }: MarketingMessage) => (imageUrl ? { url: imageUrl, from: id } : null);

const goOnWith = (draft: MarketingMessage): EditorStart => ({
  id: draft.id,
  revision: draft.revision,
  fixesId: draft.fixesId,
  draft: draftOf(draft),
  picture: pictureOf(draft),
  note: draft.statusNote,
});

/**
 * Meta does not let a message be changed once it has it. So only a draft is
 * written over, and every other message is the start of a new one. null for a
 * draft that Meta may already have.
 */
export function editorStart(message: MarketingMessage | null, state: SendingState): EditorStart | null {
  if (!message) return { id: null, revision: null, fixesId: null, draft: EMPTY, picture: null, note: '' };
  const stage = stageOf(message, state);
  if (stage === 'unclear') return null;
  if (stage === 'draft') return goOnWith(message);

  const isFix = stage === 'rejected' || stage === 'unavailable' || stage === 'ready';
  const started = isFix ? state.messages.find((other) => other.fixesId === message.id && isOpenDraft(other)) : undefined;
  if (started) return goOnWith(started);
  return {
    id: null,
    revision: null,
    fixesId: isFix ? message.id : null,
    draft: draftOf(message),
    picture: pictureOf(message),
    note: '',
  };
}

const SITE = 'https://www.kidcode.org.il';

/** Pages of the shop a button can lead to. */
export const BUTTON_PLACES: readonly { label: string; url: string }[] = [
  { label: 'דף הבית', url: `${SITE}/` },
  ...[riddlesBook, ...books].map((book) => ({ label: book.name, url: `${SITE}${productHref(book)}` })),
];

/** 'none' without a button, 'other' for an address that is not one of the places, or is still missing. */
export function placeOf({ buttonLabel, buttonUrl: url }: Pick<MessageDraft, 'buttonLabel' | 'buttonUrl'>): string {
  if (url === '' && buttonLabel === '') return 'none';
  return BUTTON_PLACES.some((place) => place.url === url) ? url : 'other';
}

const COUNTED: Record<number, string> = { 1: 'דבר אחד', 2: 'שני דברים' };

export const problemsTitle = (count: number) =>
  `${COUNTED[count] ?? `${count} דברים`} לתקן לפני ששולחים לאישור. כל מה שכתבת נשמר.`;
