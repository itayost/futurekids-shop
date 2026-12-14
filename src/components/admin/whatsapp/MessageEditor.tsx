'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { EditorField } from '@/components/admin/whatsapp/EditorField';
import { MessagePreview } from '@/components/admin/whatsapp/MessagePreview';
import {
  LIMITS,
  NAME_TOKEN,
  checkDraft,
  toMetaBody,
  usesName,
  type DraftProblem,
  type MessageDraft,
} from '@/lib/wa-marketing/compose';
import { imageProblems, useChosenImage } from '@/components/admin/whatsapp/useChosenImage';
import { OPT_OUT_BUTTON_LABEL } from '@/lib/whatsapp/opt-out-text';

type Field = DraftProblem['field'];

const FIELD_ORDER: Field[] = ['title', 'image', 'body', 'button'];
const INPUT = 'input-brutal rounded-lg p-3 bg-gray-50 w-full';
const LIST_ADDRESS = '/admin/whatsapp/messages';
const API_ADDRESS = '/api/admin/whatsapp/messages';

const TEXT = {
  sendFailed: 'שגיאה בשליחת ההודעה. נסו שוב.',
  login: 'יש להתחבר דרך עמוד האדמין',
  metaRefused: 'Meta לא קיבלה את ההודעה:',
} as const;

export interface EditorStart {
  draft: MessageDraft;
  /** Set only when the copied message is a draft: sending replaces it. */
  replacesId: number | null;
  /** The copied message had an image, which a copy cannot carry over. */
  hadImage: boolean;
}

interface MessageEditorProps {
  start: EditorStart;
  imagesEnabled: boolean;
  /** toMetaBody texts of the messages already sent to Meta. */
  existingBodies: string[];
}

async function readAnswer(res: Response): Promise<Record<string, unknown>> {
  try {
    const body: unknown = await res.json();
    return typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function MessageEditor({ start, imagesEnabled, existingBodies }: MessageEditorProps) {
  const router = useRouter();
  const [draft, setDraft] = useState<MessageDraft>(start.draft);
  const [touched, setTouched] = useState<ReadonlySet<Field>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [serverProblems, setServerProblems] = useState<DraftProblem[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const buttonRef = useRef<HTMLInputElement>(null);
  const cursorRef = useRef<number | null>(null);
  const { file, url: imageUrl, choose: chooseImage } = useChosenImage();

  useEffect(() => {
    if (cursorRef.current === null) return;
    bodyRef.current?.focus();
    bodyRef.current?.setSelectionRange(cursorRef.current, cursorRef.current);
    cursorRef.current = null;
  }, [draft.body]);

  const checkable = imagesEnabled ? file : null;
  const problems = [...checkDraft(draft, existingBodies), ...imageProblems(checkable)];

  const problemsFor = (field: Field): string[] => {
    const shown = submitted || touched.has(field) ? problems.filter((p) => p.field === field) : [];
    const fromServer = serverProblems.filter((p) => p.field === field);
    return [...new Set([...shown, ...fromServer].map((p) => p.text))];
  };
  const fieldProps = (field: Field) => {
    const has = problemsFor(field).length > 0;
    return {
      'aria-invalid': has ? true : undefined,
      'aria-describedby': has ? `problems-${field}` : undefined,
      onBlur: () => setTouched((current) => new Set(current).add(field)),
    };
  };

  const edit = (changes: Partial<MessageDraft>) => setDraft((current) => ({ ...current, ...changes }));

  const insertName = () => {
    const area = bodyRef.current;
    const from = area?.selectionStart ?? draft.body.length;
    const to = area?.selectionEnd ?? from;
    cursorRef.current = from + NAME_TOKEN.length;
    edit({ body: draft.body.slice(0, from) + NAME_TOKEN + draft.body.slice(to) });
  };

  const focusFirst = (list: DraftProblem[]) => {
    const first = FIELD_ORDER.find((field) => list.some((p) => p.field === field));
    const targets = { title: titleRef, image: imageRef, body: bodyRef, button: buttonRef };
    if (first) targets[first].current?.focus();
  };

  const showFailure = async (res: Response) => {
    const answer = await readAnswer(res);
    if (res.status === 401) return setFormError(TEXT.login);
    if (res.status === 400 && Array.isArray(answer.problems)) {
      const list = answer.problems as DraftProblem[];
      setServerProblems(list);
      return focusFirst(list);
    }
    if (res.status === 502 && typeof answer.metaError === 'string') {
      return setFormError(`${TEXT.metaRefused} ${answer.metaError}`);
    }
    setFormError(typeof answer.error === 'string' ? answer.error : TEXT.sendFailed);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sendingRef.current) return;
    setSubmitted(true);
    setServerProblems([]);
    setFormError(null);
    if (problems.length > 0) return focusFirst(problems);

    sendingRef.current = true;
    setSending(true);
    const form = new FormData();
    form.set('title', draft.title);
    form.set('body', draft.body);
    form.set('buttonLabel', draft.buttonLabel);
    form.set('buttonUrl', draft.buttonUrl);
    form.set('replacesId', start.replacesId === null ? '' : String(start.replacesId));
    if (imagesEnabled && file) form.set('image', file);

    try {
      const res = await fetch(API_ADDRESS, { method: 'POST', body: form });
      if (res.ok) return router.push(LIST_ADDRESS);
      await showFailure(res);
    } catch {
      setFormError(TEXT.sendFailed);
    }
    sendingRef.current = false;
    setSending(false);
  };

  const needsImageAgain = start.hadImage && imagesEnabled && !file;
  const used = toMetaBody(draft.body).length;

  return (
    <div className="grid gap-8 lg:grid-cols-2 items-start">
      <form onSubmit={submit} noValidate className="space-y-5 min-w-0">
        <EditorField controlId="title" label="שם ההודעה" problemsId="problems-title" problems={problemsFor('title')}>
          <input
            id="title"
            ref={titleRef}
            value={draft.title}
            maxLength={LIMITS.title * 2}
            onChange={(e) => edit({ title: e.target.value })}
            className={INPUT}
            {...fieldProps('title')}
          />
        </EditorField>

        {imagesEnabled && (
          <EditorField
            controlId="image"
            label="תמונה"
            problemsId="problems-image"
            problems={problemsFor('image')}
            hint={needsImageAgain && <p className="text-sm font-bold text-amber-700">צריך לבחור את התמונה שוב.</p>}
          >
            <input
              id="image"
              ref={imageRef}
              type="file"
              accept="image/jpeg,image/png"
              onChange={(e) => {
                chooseImage(e.target.files?.[0] ?? null);
                setTouched((current) => new Set(current).add('image'));
              }}
              className={INPUT}
              {...fieldProps('image')}
            />
          </EditorField>
        )}

        <EditorField
          controlId="body"
          label="נוסח ההודעה"
          problemsId="problems-body"
          problems={problemsFor('body')}
          hint={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={insertName}
                disabled={usesName(draft.body)}
                className="text-sm font-bold rounded-full px-3 py-0.5 border-2 border-[#545454] bg-amber-50 disabled:opacity-50"
              >
                הוסף שם פרטי
              </button>
              <span dir="ltr" className="text-sm text-gray-500">{`${used.toLocaleString('en-US')} / ${LIMITS.body.toLocaleString('en-US')}`}</span>
            </div>
          }
        >
          <textarea
            id="body"
            ref={bodyRef}
            rows={7}
            dir="auto"
            value={draft.body}
            onChange={(e) => edit({ body: e.target.value })}
            className={INPUT}
            {...fieldProps('body')}
          />
        </EditorField>

        <div className="grid gap-4 sm:grid-cols-2">
          <EditorField controlId="button-label" label="כיתוב על הכפתור" problemsId="problems-button" problems={problemsFor('button')}>
            <input
              id="button-label"
              ref={buttonRef}
              value={draft.buttonLabel}
              onChange={(e) => edit({ buttonLabel: e.target.value })}
              className={INPUT}
              {...fieldProps('button')}
            />
          </EditorField>
          <EditorField controlId="button-url" label="קישור של הכפתור" problemsId="problems-button-url" problems={[]}>
            <input
              id="button-url"
              type="url"
              dir="ltr"
              value={draft.buttonUrl}
              onChange={(e) => edit({ buttonUrl: e.target.value })}
              className={INPUT}
              {...fieldProps('button')}
            />
          </EditorField>
        </div>

        <p className="text-sm font-bold text-gray-600">{`כפתור "${OPT_OUT_BUTTON_LABEL}" מצורף לכל הודעה.`}</p>

        {formError && (
          <p role="alert" className="font-bold text-red-600">
            {formError}
          </p>
        )}
        <button
          type="submit"
          disabled={sending}
          className="btn-retro font-bold rounded-xl px-6 py-3 border-2 border-[#545454] bg-pink-500 text-white disabled:opacity-60"
        >
          {sending ? 'שולחים...' : 'שליחה לאישור של Meta'}
        </button>
      </form>

      <div className="min-w-0 lg:sticky lg:top-6">
        <MessagePreview body={draft.body} imageUrl={imageUrl} buttonLabel={draft.buttonLabel} />
      </div>
    </div>
  );
}
