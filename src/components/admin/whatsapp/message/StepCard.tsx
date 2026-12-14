import { ALARM_CARD, CARD } from '../../styles';
import { StatusLine, type Tone } from '../StatusLine';

interface Props {
  tone: Tone;
  status: React.ReactNode;
  title: string;
  // Something stopped halfway and waits for her.
  isAlarm?: boolean;
  children?: React.ReactNode;
}

// The one thing a message's page is about now.
export function StepCard({ tone, status, title, isAlarm = false, children }: Props) {
  return (
    <section className={`${isAlarm ? ALARM_CARD : CARD} flex flex-col gap-3.5 p-[18px] md:p-[26px]`}>
      <div className="flex flex-col gap-1.5">
        <StatusLine tone={tone}>{status}</StatusLine>
        <h2 className="break-words text-[22px] font-black leading-tight text-ink-strong [text-wrap:balance] md:text-[26px]">{title}</h2>
      </div>
      {children}
    </section>
  );
}
