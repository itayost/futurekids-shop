'use client';

import { useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, CircleAlert, Lock } from 'lucide-react';
import { emailCheckPath, EMAILS_PATH } from '@/lib/admin/path';
import { ceilingOf, emailProblems } from '@/lib/email-campaigns/content';
import type { EmailContent } from '@/lib/email-campaigns/types';
import { Field } from '../../Field';
import { INPUT } from '../FormField';
import { LIVE, NOTE, PRIMARY, SECOND } from '../styles';
import { useAction } from '../useAction';
import { useIsHere } from '../useIsHere';
import { PictureField } from '../whatsapp/editor/PictureField';
import { SaveLine } from '../whatsapp/editor/SaveLine';
import { ViewSwitch, type View } from '../whatsapp/editor/ViewSwitch';
import { contentOf } from './email-work';
import { EmailBodyField } from './EmailBodyField';
import { EmailButtonFields } from './EmailButtonFields';
import { EmailPreview } from './EmailPreview';
import { EmailSteps } from './EmailSteps';
import { RemoveEmailDraft } from './RemoveEmailDraft';
import { useEmailDraft, type EmailDraftStart } from './useEmailDraft';

// A picture bigger than this is made smaller first, and the server takes no more.
const PICTURE_LIMIT = { maxBytes: 2 * 1024 * 1024, tooBigText: 'התמונה גדולה מדי: עד 2MB.' } as const;

const FIELD_NAMES: Record<keyof EmailContent, string> = {
  name: 'שם המייל',
  subject: 'שורת הנושא',
  preheader: 'שורה קצרה אחרי הנושא',
  headline: 'כותרת בתוך המייל',
  body: 'מה כותבים',
  buttonLabel: 'מה כתוב על הכפתור',
  buttonUrl: 'הקישור של הכפתור',
  imageUrl: 'תמונה',
};

const SUBJECT_PREFIX_LABEL = 'פרסומת:';

const FAILED_TEXT = 'מה שכתבת לא נשמר. כדאי לבדוק את האינטרנט.';
const GONE_FALLBACK = 'המייל כבר נשלח, נמחק או השתנה במסך אחר. מה שכתבת כאן לא נשמר בו.';

export function EmailEditor({ start }: { start: EmailDraftStart }) {
  const { text, picture, id, saveState, goneText, refusal, pictureProblem, edit, setPicture, keep, letGo, latest } = useEmailDraft(start);
  const [view, setView] = useState<View>('write');
  const { busy, run } = useAction();
  const isHere = useIsHere();
  const router = useRouter();
  const prefixId = useId();
  const problemsId = useId();

  const image = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const url = useRef<HTMLInputElement>(null);

  const content = useMemo(() => contentOf({ text, picture }), [text, picture]);
  const problems = emailProblems(content);
  const isGone = saveState === 'gone';

  // A picture the server did not take is not left out without a word: the first
  // press stops for it. The next one goes on without the picture.
  const toldPicture = useRef<string | null>(null);

  // What is saved first, so that the check sees what is written.
  const goOn = async () => {
    const end = await keep();
    const work = latest();
    // A save that failed or was refused says so above.
    if (end.kind === 'failed' || work.id === null) return;
    const problem = end.kind === 'withoutPicture' ? end.problem : pictureProblem;
    if (problem && problem !== toldPicture.current) {
      toldPicture.current = problem;
      setView('write');
      image.current?.focus();
      return;
    }
    if (isHere.current) router.push(emailCheckPath(work.id));
  };

  // The one place that says what went wrong with keeping it. The empty box
  // stays, so that a screen reader hears the text when it comes.
  const alert = () => {
    if (isGone) {
      return {
        text: goneText || GONE_FALLBACK,
        way: (
          <Link href={EMAILS_PATH} className={SECOND}>
            למיילים
          </Link>
        ),
      };
    }
    if (saveState === 'failed') {
      return {
        text: refusal ? `${FAILED_TEXT} ${refusal}` : FAILED_TEXT,
        way: (
          <button type="button" onClick={() => void keep()} className={SECOND}>
            לנסות שוב
          </button>
        ),
      };
    }
    return null;
  };
  const shown = alert();

  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_380px] md:gap-x-14">
      <div className="flex min-w-0 flex-col gap-5 md:col-start-1">
        <EmailSteps at={1} />
        <ViewSwitch view={view} onChange={setView} />
        <div role="alert" className={LIVE}>
          {shown && (
            <div className="flex flex-col items-start gap-3 rounded-xl border-2 border-brick bg-brick-wash px-3.5 py-3">
              <p className="flex items-start gap-2.5 font-bold leading-normal text-ink-strong">
                <CircleAlert aria-hidden className="h-[22px] w-[22px] shrink-0 text-brick" />
                <span className="min-w-0 break-words">{shown.text}</span>
              </p>
              {shown.way}
            </div>
          )}
        </div>
        {/* An email that was sent, deleted or changed elsewhere is not written over. */}
        <fieldset
          disabled={busy || isGone}
          className={`min-w-0 flex-col gap-5 disabled:opacity-60 ${view === 'write' ? 'flex' : 'hidden md:flex'}`}
        >
          <SaveLine state={saveState} />
          <Field label="שם המייל" hint="רק לך. חברי המועדון לא רואים אותו.">
            {(control) => (
              <input
                {...control}
                autoComplete="off"
                maxLength={ceilingOf('name')}
                value={text.name}
                onChange={(event) => edit({ name: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          <Field label="שורת הנושא" hint='מייל שיווקי חייב להתחיל במילה "פרסומת". היא מתווספת לבד ואי אפשר למחוק אותה.'>
            {(control) => (
              <div className="input-brutal flex min-h-[50px] items-center gap-2 bg-field-fill ps-3 pe-2 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
                <span
                  id={prefixId}
                  className="inline-flex shrink-0 items-center gap-[5px] rounded-md bg-ink px-[9px] py-[5px] text-sm font-bold leading-tight text-white"
                >
                  <Lock aria-hidden className="h-[13px] w-[13px]" />
                  {SUBJECT_PREFIX_LABEL}
                </span>
                <input
                  {...control}
                  aria-describedby={`${prefixId} ${control['aria-describedby'] ?? ''}`.trim()}
                  autoComplete="off"
                  maxLength={ceilingOf('subject')}
                value={text.subject}
                  onChange={(event) => edit({ subject: event.target.value })}
                  className="min-w-0 flex-1 bg-transparent py-1.5 text-ink-strong outline-none"
                />
              </div>
            )}
          </Field>
          <Field label="שורה קצרה אחרי הנושא" isOptional hint="רואים אותה בתיבת הדואר, עוד לפני שפותחים.">
            {(control) => (
              <input
                {...control}
                autoComplete="off"
                maxLength={ceilingOf('preheader')}
                value={text.preheader}
                onChange={(event) => edit({ preheader: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          <PictureField
            picture={picture}
            problem={pictureProblem}
            label="תמונה למעלה"
            limit={PICTURE_LIMIT}
            onChange={(next, problem) => setPicture(next, problem)}
            inputRef={image}
          />
          <Field label="כותרת בתוך המייל">
            {(control) => (
              <input
                {...control}
                autoComplete="off"
                maxLength={ceilingOf('headline')}
                value={text.headline}
                onChange={(event) => edit({ headline: event.target.value })}
                className={`${INPUT} font-bold`}
              />
            )}
          </Field>
          <EmailBodyField value={text.body} onChange={(value) => edit({ body: value })} inputRef={body} />
          <EmailButtonFields text={text} onChange={edit} urlRef={url} />
        </fieldset>
      </div>
      <div
        className={`min-w-0 md:sticky md:top-6 md:col-start-2 md:row-span-2 md:row-start-1 md:block ${view === 'look' ? '' : 'hidden'}`}
      >
        <EmailPreview content={content} />
      </div>
      <div className="flex min-w-0 flex-col gap-5 md:col-start-1">
        <p className={`${NOTE} text-[15px]`}>
          בתחתית כל מייל מתווספים לבד שם החנות, הכתובת שלה וקישור להסרה. מי שמסיר את עצמו לא יקבל יותר מיילים וגם לא הודעות וואטסאפ.
        </p>
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            onClick={() => void run(goOn)}
            disabled={busy || isGone || problems.length > 0}
            aria-describedby={problemsId}
            className={PRIMARY}
          >
            {busy ? 'שומר...' : 'להמשיך לבדיקה'}
            {!busy && <ChevronLeft aria-hidden className="h-5 w-5" />}
          </button>
          <p className="text-center text-sm leading-normal text-quiet">בשלב הזה המייל עוד לא יוצא לאף אחד.</p>
        </div>
        <div id={problemsId}>
          {problems.length > 0 && (
            <>
              <p className="font-bold leading-normal text-ink-strong">לפני שממשיכים צריך לתקן:</p>
              <ul className="list-disc ps-5 leading-normal">
                {problems.map(({ field, text: problem }) => (
                  <li key={field}>
                    {FIELD_NAMES[field]}: {problem}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
        {id !== null && (
          <fieldset disabled={busy} className="min-w-0">
            <RemoveEmailDraft id={id} onRemoved={letGo} />
          </fieldset>
        )}
      </div>
    </div>
  );
}
