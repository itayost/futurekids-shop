import { CHECKOUT_CONSENT_TEXT } from '@/lib/whatsapp/consent-text';
import { maskPhone, normalizeIsraeliMobile } from '@/lib/whatsapp/phone';
import type { CartSequenceRepository, SequenceItem } from './store';
import { firstDueAt, newRestoreToken } from './steps';

export type IntakeOutcome = 'no-consent' | 'invalid-phone' | 'started' | 'refreshed' | 'cooldown';

export interface IntakeInput {
  orderId: string;
  rawPhone: string;
  email: string;
  firstName: string;
  items: SequenceItem[];
  consent: boolean;
  createdAt: Date;
}

export interface IntakeDeps {
  repository: CartSequenceRepository;
  newToken?: () => string;
}

/**
 * Starts the reminder series for a checkout, or refreshes the one already
 * running for the same phone. Never writes anything without consent.
 */
export async function startCartSequence(
  input: IntakeInput,
  deps: IntakeDeps,
): Promise<IntakeOutcome> {
  if (!input.consent) return 'no-consent';

  const phone = normalizeIsraeliMobile(input.rawPhone);
  if (!phone.ok) return 'invalid-phone';
  const { e164 } = phone;
  const { repository } = deps;
  const details = {
    orderId: input.orderId,
    email: input.email,
    firstName: input.firstName,
    items: input.items,
  };

  const activeId = await repository.activeIdForPhone(e164);
  if (activeId !== null) {
    await repository.refresh(activeId, details);
    console.log(`cart sequence ${activeId} refreshed for ${maskPhone(e164)}`);
    return 'refreshed';
  }

  if (await repository.startedWithinCooldown(e164, input.createdAt)) return 'cooldown';

  const newId = await repository.insert({
    ...details,
    phone: e164,
    restoreToken: (deps.newToken ?? newRestoreToken)(),
    consentText: CHECKOUT_CONSENT_TEXT,
    createdAt: input.createdAt,
    nextDueAt: firstDueAt(input.createdAt),
  });
  if (newId !== null) {
    console.log(`cart sequence ${newId} started for ${maskPhone(e164)}`);
    return 'started';
  }

  // A concurrent checkout for the same phone won the one-active-per-phone index.
  const winnerId = await repository.activeIdForPhone(e164);
  if (winnerId === null) {
    throw new Error('cart sequence insert conflicted but no active sequence exists');
  }
  await repository.refresh(winnerId, details);
  return 'refreshed';
}

const WITHDRAWN_NOTE = 'consent withdrawn at checkout';

/**
 * A checkout with the reminder box unticked withdraws consent: the series
 * running for the same phone and the same email stops. Matching both keeps an
 * anonymous checkout with someone else's phone from stopping their series.
 * Returns how many series were cancelled.
 */
export async function withdrawCartSequenceConsent(
  rawPhone: string,
  email: string,
  deps: { repository: Pick<CartSequenceRepository, 'cancelActiveForContact'> },
): Promise<number> {
  const phone = normalizeIsraeliMobile(rawPhone);
  const normalizedEmail = email.trim().toLowerCase();
  if (!phone.ok || !normalizedEmail) return 0;
  return deps.repository.cancelActiveForContact(phone.e164, normalizedEmail, WITHDRAWN_NOTE);
}
