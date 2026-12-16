import { describeError, redact } from '@/lib/cart-sequence/redact';
import { WhatsAppSendError, WhatsAppTokenError } from '@/lib/whatsapp/graph';
import type { MessageImage, TemplateApi } from '@/lib/whatsapp/template-api';
import { EXAMPLE_NAME, checkDraft, metaTemplateName, toMetaBody, usesName, type DraftProblem } from './compose';
import { claimDraft, noteOnDraft, settleDraft, type SavedDraft } from './drafts';
import type { loadStoredImage } from './images';
import { NOT_SENT_NOTE, UNKNOWN_OUTCOME_NOTE } from './message-notes';
import { fromMetaStatus, listMessages, syncMessages } from './messages';
import { isOpenDraft, type MarketingMessage } from './types';

export type SubmitResult =
  | { ok: true }
  | { ok: false; problems: DraftProblem[] }
  | { ok: false; metaError: string }
  /** Not the draft she sees any more: sent already, being sent, removed, or changed on another screen. */
  | { ok: false; gone: true };

interface SubmitDeps {
  api: TemplateApi;
  loadImage: typeof loadStoredImage;
  now: () => Date;
}

const IMAGE_UNREADABLE: DraftProblem = { field: 'image', text: 'לא הצלחנו לקרוא את התמונה. אפשר לבחור אותה שוב.' };

function refusalReason(error: WhatsAppSendError): string {
  const own = error.userMessage ? redact(error.userMessage).trim() : '';
  return own !== '' ? own : `Meta לא קיבלה את ההודעה (קוד ${error.code}).`;
}

/**
 * Three endings: Meta refused with a code (its reason); nothing was sent (no
 * token, or it failed before the creation); or the creation was tried and nobody
 * knows.
 */
function failureNote(error: unknown, creationAttempted: boolean): string {
  if (error instanceof WhatsAppTokenError) return NOT_SENT_NOTE;
  if (error instanceof WhatsAppSendError && error.code !== null) return refusalReason(error);
  return creationAttempted ? UNKNOWN_OUTCOME_NOTE : NOT_SENT_NOTE;
}

/** A failed sync must not stop a message from being sent; the stored statuses are just older. */
async function trySync(api: Pick<TemplateApi, 'list'>): Promise<void> {
  try {
    await syncMessages(api);
  } catch (error) {
    console.error('WhatsApp message sync failed:', describeError(error));
  }
}

function problemsOf(message: MarketingMessage, all: MarketingMessage[]): DraftProblem[] {
  const sentBodies = all.filter((other) => other.status !== 'draft').map((other) => toMetaBody(other.body));
  const { title, body, button } = message;
  return checkDraft({ title, body, buttonLabel: button?.label ?? '', buttonUrl: button?.url ?? '' }, sentBodies);
}

/** Creates the message at Meta and writes down what came of it. */
async function create(message: MarketingMessage, image: MessageImage | null, deps: SubmitDeps): Promise<SubmitResult> {
  const { id, revision, body, button } = message;
  const name = metaTemplateName(deps.now());
  let claimed = false;
  try {
    const headerHandle = image ? await deps.api.uploadImage(image) : null;
    claimed = await claimDraft(id, name, revision);
    if (!claimed) return { ok: false, gone: true };

    const created = await deps.api.create({
      name,
      metaBody: toMetaBody(body),
      usesName: usesName(body),
      exampleName: EXAMPLE_NAME,
      button,
      headerHandle,
    });
    const next = fromMetaStatus(created.status);
    await settleDraft(id, name, next.status === 'unavailable' ? 'pending' : next.status, '');
    return { ok: true };
  } catch (error) {
    console.error('WhatsApp message submit failed:', describeError(error));
    const note = failureNote(error, claimed);
    await (claimed ? settleDraft(id, name, 'draft', note) : noteOnDraft(id, note));
    return { ok: false, metaError: note };
  }
}

/**
 * Sends a saved draft to Meta for approval: the text of `revision`, the one she
 * saw when she pressed. The same row goes on as the message.
 */
export async function submitDraft(draft: SavedDraft, deps: SubmitDeps): Promise<SubmitResult> {
  await trySync(deps.api);

  const all = await listMessages();
  const message = all.find(({ id, revision }) => id === draft.id && revision === draft.revision);
  if (!message || !isOpenDraft(message)) return { ok: false, gone: true };

  const problems = problemsOf(message, all);
  if (problems.length > 0) return { ok: false, problems };

  let image: MessageImage | null = null;
  if (message.imageUrl) {
    try {
      image = await deps.loadImage(message.imageUrl);
    } catch (error) {
      console.error('WhatsApp stored image failed:', describeError(error));
      return { ok: false, problems: [IMAGE_UNREADABLE] };
    }
  }
  return create(message, image, deps);
}
