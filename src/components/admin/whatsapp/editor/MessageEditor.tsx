'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Send } from 'lucide-react';
import { messagePath } from '@/lib/admin/path';
import { submitDraft } from '@/lib/admin/whatsapp-api';
import { checkDraft, type DraftProblem, type MessageDraft } from '@/lib/wa-marketing/compose';
import { OPT_OUT_BUTTON_LABEL } from '@/lib/whatsapp/opt-out-text';
import { Field } from '../../../Field';
import { INPUT } from '../../FormField';
import { NOTE, PRIMARY } from '../../styles';
import { useAction } from '../../useAction';
import { useIsHere } from '../../useIsHere';
import { MessagePreview } from '../MessagePreview';
import { RemoveMessage } from '../RemoveMessage';
import { Section } from '../Section';
import { useWhatsapp } from '../WhatsappProvider';
import { BodyField } from './BodyField';
import { ButtonFields } from './ButtonFields';
import { EditorAlert, type Outcome } from './EditorAlert';
import { PictureField } from './PictureField';
import { SaveLine } from './SaveLine';
import { useDraft, type DraftStart } from './useDraft';
import { ViewSwitch, type View } from './ViewSwitch';
import { asMessage } from './work';

const FIELD_ORDER = ['title', 'image', 'body', 'buttonUrl', 'buttonLabel'] as const;

interface Props {
  start: DraftStart;
  // Why Meta did not take this draft when it was sent.
  note: string;
}

export function MessageEditor({ start, note }: Props) {
  const { canAttachImage, guarded, showMessage, reload } = useWhatsapp();
  const { draft, picture, id, saveState, pictureProblem, edit, setPicture, keep, keepAsNew, loseIt, letGo, latest } =
    useDraft(start);
  const [view, setView] = useState<View>('write');
  // What is wrong is said only once she tried to send.
  const [wasTried, setWasTried] = useState(false);
  const [serverProblems, setServerProblems] = useState<DraftProblem[]>([]);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const { busy, run } = useAction();
  const isHere = useIsHere();
  const router = useRouter();

  const title = useRef<HTMLInputElement>(null);
  const image = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLTextAreaElement>(null);
  const buttonUrl = useRef<HTMLInputElement>(null);
  const buttonLabel = useRef<HTMLInputElement>(null);

  const ownProblems = checkDraft(draft, []);
  const refusedPicture: DraftProblem[] = pictureProblem ? [{ field: 'image', text: pictureProblem }] : [];
  const problems = [...(wasTried ? [...ownProblems, ...refusedPicture] : []), ...serverProblems];
  const errorsOf = (field: DraftProblem['field']) => [
    ...new Set(problems.filter((problem) => problem.field === field).map(({ text }) => text)),
  ];

  // The fields are drawn again, and open, before the focus moves: on a phone the
  // preview may be in their place.
  const focusNext = useRef<DraftProblem['field'] | null>(null);
  useEffect(() => {
    if (!focusNext.current || busy) return;
    const fields = { title, image, body, buttonUrl, buttonLabel };
    fields[focusNext.current].current?.focus();
    focusNext.current = null;
  });

  const showProblems = (found: DraftProblem[]) => {
    focusNext.current = FIELD_ORDER.find((field) => found.some((problem) => problem.field === field)) ?? null;
    setView('write');
  };

  const write = (changes: Partial<MessageDraft>) => {
    edit(changes);
    setServerProblems((current) => current.filter(({ field }) => !(field in changes)));
  };

  // A picture the server did not take is not left out without a word: the first
  // press stops for it. The next one sends the message as it is.
  const toldPicture = useRef<string | null>(null);
  const stopForPicture = (text: string) => {
    toldPicture.current = text;
    showProblems([{ field: 'image', text }]);
  };

  const send = async () => {
    setWasTried(true);
    setOutcome(null);
    setServerProblems([]);
    if (ownProblems.length > 0) return showProblems([...ownProblems, ...refusedPicture]);
    if (pictureProblem && pictureProblem !== toldPicture.current) return stopForPicture(pictureProblem);

    const end = await keep();
    if (end.kind === 'withoutPicture') return stopForPicture(end.problem);
    const work = latest();
    if (end.kind === 'failed' || work.id === null || work.revision === null) return;

    const result = await guarded(submitDraft({ id: work.id, revision: work.revision }));
    if (result.kind === 'sent') {
      letGo();
      showMessage({ ...asMessage(work.id, work), status: 'pending' });
      if (isHere.current) router.replace(messagePath(work.id));
      return;
    }
    // Nobody is here to read it, so the list says where the message stands.
    if (!isHere.current) return reload();
    if (result.kind === 'gone') return loseIt();
    if (result.kind === 'problems') {
      setServerProblems(result.problems);
      return showProblems(result.problems);
    }
    setOutcome(result);
    if (result.kind === 'unclear') {
      letGo();
      void reload();
    }
  };

  const isUnclear = outcome?.kind === 'unclear';
  const action = (
    <div className="flex flex-col gap-3 md:flex-row md:items-center md:gap-[18px]">
      <button type="button" onClick={() => void run(send)} disabled={busy} className={PRIMARY}>
        <Send aria-hidden className="h-5 w-5" />
        {busy ? 'שולח לאישור...' : 'לשלוח לאישור של Meta'}
      </button>
      <p className="text-center text-sm leading-normal text-quiet">בשלב הזה ההודעה עוד לא יוצאת ללקוחות.</p>
    </div>
  );

  return (
    <div className="grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_380px] md:gap-x-14">
      <div className="flex min-w-0 flex-col gap-5 md:col-start-1">
        <ViewSwitch view={view} onChange={setView} />
        <EditorAlert
          saveState={saveState}
          outcome={outcome}
          problemCount={problems.length}
          onKeep={() => void keep()}
          onKeepAsNew={() => void keepAsNew()}
        />
        {note && !wasTried && <p className={NOTE}>{note}</p>}
        {/* What is on its way to Meta, or may be there, is not changed under it. */}
        <fieldset
          disabled={busy || isUnclear}
          className={`min-w-0 flex-col gap-5 disabled:opacity-60 ${view === 'write' ? 'flex' : 'hidden md:flex'}`}
        >
          {!isUnclear && <SaveLine state={saveState} />}
          <Field label="שם ההודעה" hint="רק לך. הלקוחות לא רואים אותו." errors={errorsOf('title')}>
            {(control) => (
              <input
                {...control}
                ref={title}
                autoComplete="off"
                value={draft.title}
                onChange={(event) => write({ title: event.target.value })}
                className={INPUT}
              />
            )}
          </Field>
          {canAttachImage && (
            <PictureField
              picture={picture}
              problem={pictureProblem ?? errorsOf('image')[0] ?? null}
              onChange={(next, problem) => {
                setPicture(next, problem);
                setServerProblems((current) => current.filter(({ field }) => field !== 'image'));
              }}
              inputRef={image}
            />
          )}
          <BodyField value={draft.body} errors={errorsOf('body')} onChange={(text) => write({ body: text })} inputRef={body} />
          <ButtonFields
            draft={draft}
            errors={{ buttonUrl: errorsOf('buttonUrl'), buttonLabel: errorsOf('buttonLabel') }}
            onChange={write}
            refs={{ buttonUrl, buttonLabel }}
          />
        </fieldset>
      </div>
      <div
        className={`min-w-0 md:sticky md:top-6 md:col-start-2 md:row-span-2 md:row-start-1 md:block ${view === 'look' ? '' : 'hidden'}`}
      >
        <Section title="איך זה ייראה">
          <p className="leading-normal">כך לקוחה בשם דנה תראה את ההודעה בטלפון.</p>
          <MessagePreview body={draft.body} imageUrl={picture?.url ?? null} buttonLabel={draft.buttonLabel} />
        </Section>
      </div>
      <div className="flex min-w-0 flex-col gap-5 md:col-start-1">
        <p className="text-sm leading-normal text-quiet">
          כפתור &quot;{OPT_OUT_BUTTON_LABEL}&quot; ושורת &quot;נשלח מ-KidCode&quot; מתווספים לבד לכל הודעה.
        </p>
        {!isUnclear && action}
        {id !== null && !isUnclear && (
          <fieldset disabled={busy} className="min-w-0">
            <RemoveMessage id={id} what="הטיוטה" onRemoved={letGo} />
          </fieldset>
        )}
      </div>
    </div>
  );
}
