import type { LucideIcon } from 'lucide-react';
import { CARD, DANGER, SECOND } from './styles';

interface Props {
  title: React.ReactNode;
  confirmLabel: string;
  keepLabel: string;
  icon: LucideIcon;
  busy: boolean;
  onConfirm: () => void;
  onKeep: () => void;
  // What happens, and what cannot be taken back.
  children: React.ReactNode;
}

// The question before a step that cannot be taken back. It opens on the safe
// answer.
export function ConfirmStep({ title, confirmLabel, keepLabel, icon: Icon, busy, onConfirm, onKeep, children }: Props) {
  return (
    <section className={`${CARD} flex flex-col gap-3.5 p-[18px]`}>
      <h2 className="break-words text-[22px] font-black leading-tight text-ink-strong">{title}</h2>
      {children}
      <button type="button" disabled={busy} onClick={onConfirm} className={DANGER}>
        <Icon aria-hidden className="h-5 w-5" />
        {confirmLabel}
      </button>
      <button type="button" autoFocus onClick={onKeep} className={SECOND}>
        {keepLabel}
      </button>
    </section>
  );
}
