// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', async () => (await import('@/components/admin/testing-nav')).navigation);

import { EmailSteps } from '@/components/admin/emails/EmailSteps';
import { aCampaign, anEmail, CHANGED_TEXT, fakeEmails, PICTURE_TEXT } from '@/components/admin/emails/testing';
import { nav } from '@/components/admin/testing-nav';
import { readyPicture } from '@/components/admin/whatsapp/editor/picture';
import { ceilingOf } from '@/lib/email-campaigns/content';
import { EMAIL_BUTTON_PLACES } from '@/lib/admin/email-editor';
import { emailIdIn } from '@/lib/admin/path';
import { section } from './testing';
import { choose, CONTINUE, field, LIST, NEW, open, pass, png, press, SAVE_AFTER_MS, type, withEditorClock, write } from './testing-editor';

withEditorClock();

const SAVED = 'נשמר כטיוטה, אפשר לצאת ולחזור';
const OPEN_DRAFT = '/admin/emails/4';
// The picture of the email, not the logo of the admin.
const pictureSrc = () => document.querySelector('img[src^="https://pictures.example"], img[src^="blob:"]')?.getAttribute('src') ?? null;
const iframe = () => screen.getByTitle<HTMLIFrameElement>('תצוגה של המייל');

describe('the fields', () => {
  it('has the fields of the mockup, each tied to its label', async () => {
    await open();
    for (const label of ['שם המייל', 'שורת הנושא', /^שורה קצרה אחרי הנושא/, /^תמונה למעלה/, 'כותרת בתוך המייל', 'מה כותבים', 'לאן הכפתור מוביל', 'מה כתוב על הכפתור']) {
      expect(screen.getByLabelText(label)).toBeTruthy();
    }
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('מייל חדש');
    expect(screen.getByText('רק לך. חברי המועדון לא רואים אותו.')).toBeTruthy();
    expect(screen.getByText('מי שלא נתן שם יקבל "היי,"')).toBeTruthy();
  });

  it('puts the locked "פרסומת:" before the subject, which never holds it', async () => {
    const { emails } = await open();
    const subject = field('שורת הנושא');
    const chip = within(subject.parentElement as HTMLElement).getByText('פרסומת:');
    expect(chip.compareDocumentPosition(subject) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(subject.getAttribute('aria-describedby')).toContain(chip.id);
    expect(screen.getAllByRole('textbox').some((box) => (box as HTMLInputElement).value === 'פרסומת:')).toBe(false);
    type('שורת הנושא', 'שלום');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns[0].content.subject).toBe('שלום');
  });

  it('puts the first name where the cursor is', async () => {
    await open();
    type('מה כותבים', 'שלום עולם');
    field('מה כותבים').setSelectionRange(4, 4);
    press('להוסיף שם פרטי');
    expect(field('מה כותבים').value).toBe('שלום«שם פרטי» עולם');
  });

  it('stops the label of the button at 25 characters', async () => {
    await open();
    type('מה כתוב על הכפתור', 'א'.repeat(30));
    expect(field('מה כתוב על הכפתור').value).toHaveLength(25);
    expect(screen.getByText('עד 25 תווים (25 מתוך 25)')).toBeTruthy();
  });

  it('leads the button to a page of the shop, or to another link', async () => {
    await open();
    const select = field('לאן הכפתור מוביל') as unknown as HTMLSelectElement;
    const options = [...select.options].map((option) => [option.value, option.textContent]);
    expect(options).toContainEqual(['https://www.kidcode.org.il/', 'דף הבית']);
    expect(options).toContainEqual(['https://www.kidcode.org.il/bundle', 'דף המארזים']);
    expect(options).toContainEqual(['https://www.kidcode.org.il/bundle/host', 'מארז בית מארח']);
    expect(options).toContainEqual(['https://www.kidcode.org.il/riddles', 'חידה! לכל המשפחה']);
    expect(options.at(-1)).toEqual(['other', 'קישור אחר...']);
    expect(screen.queryByLabelText('הקישור')).toBeNull();
    type('לאן הכפתור מוביל', 'other');
    expect(field('הקישור').value).toBe('');
  });

  it('shows a link that is not one of the pages as "קישור אחר..." with the link in its field', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4, {}, { buttonUrl: 'https://example.com/offer' })] });
    await open(emails, OPEN_DRAFT);
    expect((field('לאן הכפתור מוביל') as unknown as HTMLSelectElement).value).toBe('other');
    expect(field('הקישור').value).toBe('https://example.com/offer');
  });

  it('shows a page of the shop as that page', async () => {
    const [, product] = EMAIL_BUTTON_PLACES;
    const emails = fakeEmails({ campaigns: [aCampaign(4, {}, { buttonUrl: product.url })] });
    await open(emails, OPEN_DRAFT);
    expect((field('לאן הכפתור מוביל') as unknown as HTMLSelectElement).value).toBe(product.url);
    expect(screen.queryByLabelText('הקישור')).toBeNull();
  });
});

describe('keeping what is written', () => {
  it('keeps it by itself, once, after a pause, and says so', async () => {
    const replace = vi.spyOn(window.history, 'replaceState');
    const { emails, saves } = await open();
    type('שם המייל', 'חנוכה');
    await pass(SAVE_AFTER_MS - 100);
    write();
    await pass(SAVE_AFTER_MS - 100);
    expect(saves()).toHaveLength(0);
    await pass(100);
    expect(saves()).toHaveLength(1);
    expect(emails.campaigns[0].content).toMatchObject({ name: 'חידה לכל נר', subject: 'חידה חדשה לכל ערב', buttonLabel: 'להציץ בספר' });
    expect(screen.getByText(SAVED)).toBeTruthy();
    // The address is the draft's own from now on.
    expect(replace).toHaveBeenCalledWith(null, '', '/admin/emails/1');

    type('כותרת בתוך המייל', 'כותרת אחרת');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns).toHaveLength(1);
    expect(emails.campaigns[0].content.headline).toBe('כותרת אחרת');
  });

  it('keeps nothing before something is written', async () => {
    const { saves } = await open();
    await pass(10_000);
    act(() => nav.go(LIST));
    await pass();
    expect(saves()).toHaveLength(0);
  });

  it('keeps the last words on the way out, and the list has them', async () => {
    const { emails } = await open();
    write();
    act(() => nav.go(LIST));
    await pass();
    await pass();
    expect(emails.campaigns[0].content.name).toBe('חידה לכל נר');
    expect(section('טיוטות').getByRole('link', { name: /חידה לכל נר/ })).toBeTruthy();
  });

  it('says that it was not kept, and keeps it with the next try', async () => {
    const { emails } = await open();
    emails.next['POST /drafts'] = 'network';
    write();
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
    press('לנסות שוב');
    await pass();
    expect(screen.getByRole('alert').textContent).toBe('');
    expect(emails.campaigns[0].content.name).toBe('חידה לכל נר');
  });

  it('does not take an answer that is not the server\'s for a kept draft', async () => {
    const { emails } = await open();
    emails.next['POST /drafts'] = { status: 502, body: {} };
    write();
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
  });

  it('keeps what she wrote on the screen she left when the line was down', async () => {
    const { emails } = await open();
    emails.next['POST /drafts'] = 'network';
    write();
    act(() => nav.go(LIST));
    await pass();
    await pass();
    expect(screen.getByText(/מה שכתבת במייל "חידה לכל נר" לא נשמר/)).toBeTruthy();
    const back = screen.getByRole('link', { name: 'לחזור למייל' });
    act(() => nav.go(back.getAttribute('href') ?? ''));
    await pass();
    expect(field('שורת הנושא').value).toBe('חידה חדשה לכל ערב');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns[0].content.subject).toBe('חידה חדשה לכל ערב');
  });

  it('turns read-only when another screen wrote a newer text', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4)] });
    await open(emails, OPEN_DRAFT);
    emails.campaigns = [aCampaign(4, { revision: 2 }, { headline: 'נכתב במחשב' })];
    type('כותרת בתוך המייל', 'נכתב בטלפון');
    await pass(SAVE_AFTER_MS);
    expect(screen.getByRole('alert').textContent).toContain(CHANGED_TEXT);
    expect(field('שם המייל').matches(':disabled')).toBe(true);
    expect(screen.getByRole('button', { name: CONTINUE }).hasAttribute('disabled')).toBe(true);
    expect(screen.getAllByRole('link', { name: 'למיילים' }).some((link) => link.getAttribute('href') === LIST)).toBe(true);
    expect(emails.campaigns[0].content.headline).toBe('נכתב במחשב');
  });

  it('opens a draft with its words, and writes over it', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4)] });
    await open(emails, OPEN_DRAFT);
    expect(field('שורת הנושא').value).toBe('חידה חדשה לכל ערב של חנוכה');
    expect(screen.getByText(SAVED)).toBeTruthy();
    type('שם המייל', 'שם חדש');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns).toHaveLength(1);
    expect(emails.campaigns[0]).toMatchObject({ id: 4, revision: 2, content: { name: 'שם חדש' } });
  });
});

describe('a text that is too long', () => {
  it('cannot be typed past what the server takes, in any field', async () => {
    await open();
    const fields = [['שם המייל', 'name'], ['שורת הנושא', 'subject'], [/^שורה קצרה אחרי הנושא/, 'preheader'], ['כותרת בתוך המייל', 'headline'], ['מה כותבים', 'body']] as const;
    for (const [label, name] of fields) expect(field(label).maxLength).toBe(ceilingOf(name));
    type('לאן הכפתור מוביל', 'other');
    expect(field('הקישור').maxLength).toBe(ceilingOf('buttonUrl'));
  });

  it('that the server still refuses with 400 leaves the screen editable, with her text', async () => {
    const { emails } = await open();
    emails.next['POST /drafts'] = { status: 400, body: { error: 'בקשה לא תקינה.' } };
    write();
    await pass(SAVE_AFTER_MS);
    expect(field('שם המייל').matches(':disabled')).toBe(false);
    expect(field('שם המייל').value).toBe('חידה לכל נר');
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent).join(' ')).toContain('בקשה לא תקינה.');
    expect(screen.getByRole('button', { name: 'לנסות שוב' })).toBeTruthy();
    // Trimmed, it is kept.
    type('שם המייל', 'קצר');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns[0].content.name).toBe('קצר');
    expect(screen.getByText(SAVED)).toBeTruthy();
  });

  it('that the server refuses with 400 on the way out is kept as unsaved', async () => {
    const { emails } = await open();
    emails.next['POST /drafts'] = { status: 400, body: { error: 'בקשה לא תקינה.' } };
    write();
    act(() => nav.go(LIST));
    await pass();
    await pass();
    expect(screen.getByText(/מה שכתבת במייל "חידה לכל נר" לא נשמר/)).toBeTruthy();
  });
});

describe('the picture', () => {
  it('goes up as a file once, and after that the server keeps it', async () => {
    const { emails, saves } = await open();
    write();
    choose(png(10, 'image/png', 'cover.png'));
    await pass();
    await pass(SAVE_AFTER_MS);
    expect(saves()[0].body.image).toBeInstanceOf(File);
    expect(emails.campaigns[0].content.imageUrl).toBe('https://pictures.example/cover.png');
    // Shown from the server's address, not from memory.
    expect(pictureSrc()).toBe('https://pictures.example/cover.png');

    type('כותרת בתוך המייל', 'כותרת אחרת');
    await pass(SAVE_AFTER_MS);
    expect(saves()[1].body).toMatchObject({ keepImage: '1' });
    expect(saves()[1].body.image).toBeUndefined();
    expect(emails.campaigns[0].content.imageUrl).toBe('https://pictures.example/cover.png');
  });

  it('is taken off the email when she removes it', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4, {}, { imageUrl: 'https://pictures.example/old.png' })] });
    await open(emails, OPEN_DRAFT);
    press('להסיר תמונה');
    await pass(SAVE_AFTER_MS);
    expect(emails.campaigns[0].content.imageUrl).toBeNull();
  });

  it('is refused above 2MB with the words for it, and is not sent', async () => {
    const { saves } = await open();
    choose(png(3 * 1024 * 1024));
    await pass();
    expect(screen.getByText('התמונה גדולה מדי: עד 2MB.')).toBeTruthy();
    await pass(SAVE_AFTER_MS);
    expect(saves().every(({ body }) => body.image === undefined)).toBe(true);
  });

  it('is refused for a type that is not JPG or PNG', async () => {
    await open();
    choose(png(10, 'image/gif', 'cover.gif'));
    await pass();
    expect(screen.getByText('התמונה צריכה להיות JPG או PNG.')).toBeTruthy();
  });

  it('that the server does not take costs none of the words, and stops the first press', async () => {
    const { emails } = await open();
    emails.pictureProblem = PICTURE_TEXT;
    write();
    choose(png());
    await pass();
    await pass(SAVE_AFTER_MS);
    expect(screen.getByText(PICTURE_TEXT)).toBeTruthy();
    expect(emails.campaigns[0].content).toMatchObject({ name: 'חידה לכל נר', imageUrl: null });
    expect(pictureSrc()).toBeNull();

    press(CONTINUE);
    await pass();
    expect(nav.path()).toBe(NEW);
    press(CONTINUE);
    await pass();
    expect(nav.path()).toBe('/admin/emails/1/check');
  });
});

describe('how it will look', () => {
  it('shows the real email in a frame that runs nothing', async () => {
    await open();
    write();
    press('איך זה ייראה');
    const html = iframe().getAttribute('srcdoc') ?? '';
    expect(html).toContain('פרסומת: חידה חדשה לכל ערב');
    expect(html).toContain('KidCode, ספרי מדע וטכנולוגיה לילדים');
    expect(html).toContain('קיבלת את המייל כי אישרת לקבל עדכונים מ-KidCode.');
    expect(html).toContain('להסרה מרשימת התפוצה');
    expect(html).toContain('היי דנה, יש חידה חדשה');
    expect(html).not.toContain('href="https://');
    expect(iframe().getAttribute('sandbox')).toBe('');
  });

  it('follows what is written, and the picture of the draft', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4, {}, { imageUrl: 'https://pictures.example/old.png' })] });
    await open(emails, OPEN_DRAFT);
    type('כותרת בתוך המייל', 'כותרת חדשה לגמרי');
    expect(iframe().getAttribute('srcdoc')).toContain('כותרת חדשה לגמרי');
    expect(iframe().getAttribute('srcdoc')).toContain('https://pictures.example/old.png');
  });
});

describe('going on to the check', () => {
  it('waits, and says what is missing', async () => {
    await open();
    const button = screen.getByRole('button', { name: CONTINUE });
    expect(button.hasAttribute('disabled')).toBe(true);
    const list = screen.getAllByRole('listitem').map((item) => item.textContent);
    expect(list).toContain('שורת הנושא: צריך למלא את השדה הזה.');
    expect(list).toContain('מה כתוב על הכפתור: צריך למלא את השדה הזה.');
    expect(list).toContain('הקישור של הכפתור: צריך למלא את השדה הזה.');
    write();
    expect(screen.queryByText('לפני שממשיכים צריך לתקן:')).toBeNull();
    expect(button.hasAttribute('disabled')).toBe(false);
  });

  it('wants a link that starts with https', async () => {
    await open();
    write();
    type('לאן הכפתור מוביל', 'other');
    type('הקישור', 'http://example.com');
    expect(screen.getByText('הקישור של הכפתור: הקישור צריך להתחיל ב-https://')).toBeTruthy();
    expect(screen.getByRole('button', { name: CONTINUE }).hasAttribute('disabled')).toBe(true);
  });

  it('keeps the last change first, and then leads to the check of this email', async () => {
    const { emails, saves } = await open();
    write();
    press(CONTINUE);
    await pass();
    await pass();
    expect(saves()).toHaveLength(1);
    expect(emails.campaigns[0].content.name).toBe('חידה לכל נר');
    expect(nav.path()).toBe('/admin/emails/1/check');
  });

  it('stays, with its message, when the last change could not be kept', async () => {
    const { emails } = await open();
    write();
    emails.next['POST /drafts'] = 'network';
    press(CONTINUE);
    await pass();
    expect(nav.path()).toBe(NEW);
    expect(screen.getByRole('alert').textContent).toContain('לא נשמר');
  });

  it('stays when the server turns the save down', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4)] });
    await open(emails, OPEN_DRAFT);
    emails.campaigns = [aCampaign(4, { status: 'sending' })];
    type('כותרת בתוך המייל', 'כותרת אחרת');
    press(CONTINUE);
    await pass();
    expect(nav.path()).toBe(OPEN_DRAFT);
    expect(screen.getByRole('alert').textContent).toContain(CHANGED_TEXT);
  });
});

describe('deleting a draft', () => {
  it('asks first, and deletes after the yes', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4)], emails: [anEmail(4, { status: 'draft' })] });
    const { server } = await open(emails, OPEN_DRAFT);
    press('למחוק טיוטה');
    expect(screen.getByRole('heading', { name: 'למחוק את הטיוטה?' })).toBeTruthy();
    expect(server.changes().some(({ method }) => method === 'DELETE')).toBe(false);
    press('להשאיר');
    expect(emails.campaigns).toHaveLength(1);

    press('למחוק טיוטה');
    press('למחוק');
    await pass();
    await pass();
    expect(server.changes().filter(({ method }) => method === 'DELETE').map(({ path }) => path)).toEqual(['/api/admin/emails/4']);
    expect(emails.campaigns).toHaveLength(0);
    expect(nav.path()).toBe(LIST);
  });

  it('does not offer it before the draft is kept', async () => {
    await open();
    expect(screen.queryByRole('button', { name: 'למחוק טיוטה' })).toBeNull();
  });

  it('says why when the server keeps it', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(4)] });
    await open(emails, OPEN_DRAFT);
    emails.next['DELETE /4'] = { status: 409, body: { error: 'אפשר למחוק רק טיוטה.' } };
    press('למחוק טיוטה');
    press('למחוק');
    await pass();
    expect(screen.getByText('אפשר למחוק רק טיוטה.')).toBeTruthy();
    expect(nav.path()).toBe(OPEN_DRAFT);
  });
});

describe('an email that is not a draft', () => {
  it('is not written over: it shows its name and its result', async () => {
    const emails = fakeEmails({ campaigns: [aCampaign(9, { status: 'done' }, { name: 'ספרים למתנה' })] });
    await open(emails, '/admin/emails/9');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ספרים למתנה');
    expect(screen.getByRole('button', { name: 'להעתיק למייל חדש' })).toBeTruthy();
    expect(screen.queryByLabelText('שם המייל')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'למיילים' }).every((link) => link.getAttribute('href') === LIST)).toBe(true);
  });

  it('says when it cannot be loaded, and tries again', async () => {
    const emails = fakeEmails();
    await open(emails, '/admin/emails/77');
    expect(screen.getByRole('alert').textContent).toContain('פרטי המייל לא נטענו');
    emails.campaigns = [aCampaign(77)];
    press('לנסות שוב');
    await pass();
    expect(field('שורת הנושא').value).toBe('חידה חדשה לכל ערב של חנוכה');
  });
});

describe('the steps', () => {
  it('name the three steps and mark the one she is on', () => {
    render(<EmailSteps at={2} />);
    const steps = within(screen.getByRole('list', { name: 'שלבי המייל' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual(['כתיבה', 'בדיקה אצלי', 'שליחה']);
    expect(steps.map((step) => step.getAttribute('aria-current'))).toEqual([null, 'step', null]);
  });
});

describe('the address of an email', () => {
  it('names the draft, and none for a new one', () => {
    expect(emailIdIn('/admin/emails/new')).toBeNull();
    expect(emailIdIn('/admin/emails')).toBeNull();
    expect(emailIdIn('/admin/emails/12')).toBe(12);
    expect(emailIdIn('/admin/emails/12/check')).toBe(12);
  });
});

describe('the size of a picture', () => {
  const MB = 1024 * 1024;
  const big = (bytes: number) => new File([new Uint8Array(bytes)], 'cover.png', { type: 'image/png' });

  it('is the one of WhatsApp unless the screen says another', async () => {
    expect(await readyPicture(big(3 * MB))).toBeInstanceOf(File);
    expect(await readyPicture(big(5 * MB))).toBe('התמונה גדולה מדי: עד 4MB.');
  });

  it('is the limit the screen passes, with its own words', async () => {
    const limit = { maxBytes: 2 * MB, tooBigText: 'התמונה גדולה מדי: עד 2MB.' };
    expect(await readyPicture(big(2 * MB), limit)).toBeInstanceOf(File);
    expect(await readyPicture(big(3 * MB), limit)).toBe(limit.tooBigText);
    expect(await readyPicture(new File([new Uint8Array(1)], 'a.gif', { type: 'image/gif' }), limit)).toBe('התמונה צריכה להיות JPG או PNG.');
  });
});
