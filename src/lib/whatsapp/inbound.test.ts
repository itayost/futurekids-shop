import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleInboundMessage, OPT_OUT_CONFIRMATION, type InboundDeps } from './inbound';
import type { InboundMessage } from './meta-payload';
import { wamidRef } from './log-ref';
import { OPT_OUT_BUTTON_LABEL } from './opt-out-text';

const PHONE = '+972501234567';
// A realistic message id. Base64-decoded, it carries the sender's number.
const WAMID = 'wamid.HBgMOTcyNTAxMjM0NTY3FQIAEhgUM0VCMDRBQjM2RTRDMEQ5NkU4NjMA';

function msg(overrides: Partial<InboundMessage> = {}): InboundMessage {
  return {
    wamid: WAMID,
    from: '972501234567',
    phoneNumberId: 'own-id',
    text: 'שלום',
    messageType: 'text',
    ...overrides,
  };
}

function fakeDeps() {
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const deps = {
    ownPhoneNumberId: 'own-id',
    recordInbound: vi.fn().mockResolvedValue(true),
    recordOptOut: vi.fn().mockResolvedValue(true),
    cancelSequencesForPhone: vi.fn().mockResolvedValue(0),
    emailsForPhone: vi.fn().mockResolvedValue([]),
    unsubscribeEmail: vi.fn().mockResolvedValue(undefined),
    forgetInbound: vi.fn().mockResolvedValue(undefined),
    sendConfirmation: vi.fn().mockResolvedValue(undefined),
    logger,
  };
  return { deps, logger };
}

describe('handleInboundMessage', () => {
  let deps: ReturnType<typeof fakeDeps>['deps'];
  let logger: ReturnType<typeof fakeDeps>['logger'];
  const run = (m: InboundMessage) => handleInboundMessage(m, deps as unknown as InboundDeps);

  beforeEach(() => {
    ({ deps, logger } = fakeDeps());
  });

  it('exposes the exact confirmation text', () => {
    expect(OPT_OUT_CONFIRMATION).toBe(
      'הסרנו אותך מהרשימה. לא יישלחו אליך יותר הודעות שיווקיות מ-KidCode, לא בוואטסאפ ולא במייל.',
    );
  });

  it('ignores a message sent to another number', async () => {
    expect(await run(msg({ phoneNumberId: 'other' }))).toBe('other-number');
    expect(deps.recordInbound).not.toHaveBeenCalled();
  });

  it('handles a repeated delivery once', async () => {
    deps.recordInbound.mockResolvedValueOnce(false);
    expect(await run(msg({ text: 'הסר' }))).toBe('duplicate');
    expect(deps.recordOptOut).not.toHaveBeenCalled();
  });

  it('stores the raw number and acts on nothing when the phone does not parse', async () => {
    expect(await run(msg({ from: '12345', text: 'הסר' }))).toBe('unparseable-phone');
    expect(deps.recordInbound).toHaveBeenCalledWith(WAMID, '12345', 'text');
    expect(deps.recordOptOut).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalled();
  });

  it('on "הסר": records the opt-out, stops sequences, unsubscribes the email, confirms', async () => {
    deps.emailsForPhone.mockResolvedValue(['dana@example.test']);
    expect(await run(msg({ text: 'הסר' }))).toBe('opted-out');
    expect(deps.recordOptOut).toHaveBeenCalledWith(PHONE, 'reply', 'הסר');
    expect(deps.cancelSequencesForPhone).toHaveBeenCalledWith(PHONE);
    expect(deps.unsubscribeEmail).toHaveBeenCalledWith('dana@example.test');
    expect(deps.sendConfirmation).toHaveBeenCalledWith(PHONE);
  });

  it('records a button tap with reason "button"', async () => {
    const outcome = await run(msg({ messageType: 'button', text: OPT_OUT_BUTTON_LABEL }));
    expect(outcome).toBe('opted-out');
    expect(deps.recordOptOut).toHaveBeenCalledWith(PHONE, 'button', OPT_OUT_BUTTON_LABEL);
  });

  it('keeps the opt-out when the confirmation fails', async () => {
    deps.sendConfirmation.mockRejectedValue(new Error('131047'));
    expect(await run(msg({ text: 'הסר' }))).toBe('opted-out');
    expect(logger.error).toHaveBeenCalled();
  });

  it('still confirms and unsubscribes the other emails when one step fails', async () => {
    deps.cancelSequencesForPhone.mockRejectedValue(new Error('db'));
    deps.emailsForPhone.mockResolvedValue(['a@example.test', 'b@example.test']);
    deps.unsubscribeEmail.mockRejectedValueOnce(new Error('db'));
    expect(await run(msg({ text: 'הסר' }))).toBe('opted-out');
    expect(deps.unsubscribeEmail).toHaveBeenCalledWith('b@example.test');
    expect(deps.sendConfirmation).toHaveBeenCalledWith(PHONE);
  });

  it('lets a failed opt-out write propagate and does nothing after it', async () => {
    deps.recordOptOut.mockRejectedValue(new Error('db down'));
    await expect(run(msg({ text: 'הסר' }))).rejects.toThrow('db down');
    expect(deps.cancelSequencesForPhone).not.toHaveBeenCalled();
    expect(deps.sendConfirmation).not.toHaveBeenCalled();
  });

  it('forgets the inbound id and rethrows when the opt-out write fails', async () => {
    deps.recordOptOut.mockRejectedValue(new Error('db down'));
    await expect(run(msg({ text: 'הסר' }))).rejects.toThrow('db down');
    expect(deps.forgetInbound).toHaveBeenCalledWith(WAMID);
  });

  it('rethrows the original error and logs a manual-redo error when forgetting also fails', async () => {
    deps.recordOptOut.mockRejectedValue(new Error('db down'));
    deps.forgetInbound.mockRejectedValue(new Error('still down'));
    await expect(run(msg({ text: 'הסר' }))).rejects.toThrow('db down');
    const logged = logger.error.mock.calls.flat().join(' ');
    expect(logged).toContain(wamidRef(WAMID));
    expect(logged).not.toContain(WAMID);
    expect(logged).toContain('manual redo');
    expect(logged).not.toContain('501234567');
  });

  it('sends no second confirmation for a repeated opt-out', async () => {
    deps.recordOptOut.mockResolvedValue(false);
    expect(await run(msg({ text: 'הסר' }))).toBe('opted-out');
    expect(deps.cancelSequencesForPhone).toHaveBeenCalledWith(PHONE);
    expect(deps.sendConfirmation).not.toHaveBeenCalled();
  });

  it('confirms a repeated opt-out that stopped reminders asked for after the first one', async () => {
    deps.recordOptOut.mockResolvedValue(false);
    deps.cancelSequencesForPhone.mockResolvedValue(1);
    expect(await run(msg({ text: 'הסר' }))).toBe('opted-out');
    expect(deps.sendConfirmation).toHaveBeenCalledWith(PHONE);
  });

  it('stores nothing but the id for an ordinary support message', async () => {
    expect(await run(msg({ text: 'מתי מגיע המשלוח?' }))).toBe('recorded');
    expect(deps.recordOptOut).not.toHaveBeenCalled();
  });

  it('never logs the full phone or the message text', async () => {
    deps.sendConfirmation.mockRejectedValue(new Error('boom'));
    deps.cancelSequencesForPhone.mockRejectedValue(new Error('boom'));
    await run(msg({ text: 'הסר' }));
    await run(msg({ from: '12345', text: 'הסר' }));
    const logged = [...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls]
      .flat()
      .join(' ');
    expect(logged.length).toBeGreaterThan(0);
    expect(logged).not.toContain('501234567');
    expect(logged).not.toContain('הסר');
  });

  it('logs a reference to the message, never its id, its number or an error echoing either', async () => {
    deps.cancelSequencesForPhone.mockRejectedValue(new Error(`no row for ${WAMID} from 972501234567`));
    deps.sendConfirmation.mockRejectedValue(new Error('boom'));
    await run(msg({ text: 'הסר' }));
    await run(msg({ from: '12345', text: 'הסר' }));
    deps.recordOptOut.mockRejectedValue(new Error('db down'));
    deps.forgetInbound.mockRejectedValue(new Error('still down'));
    await expect(run(msg({ text: 'הסר' }))).rejects.toThrow('db down');

    const lines = [...logger.info.mock.calls, ...logger.warn.mock.calls, ...logger.error.mock.calls].map(
      (call) => call.map(String).join(' '),
    );
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) {
      expect(line).toContain(wamidRef(WAMID));
      expect(line).not.toContain(WAMID);
      expect(line).not.toContain('972501234567');
    }
  });
});
