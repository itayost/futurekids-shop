import { Check, CircleAlert, CircleCheck, Hourglass, Pencil, Send, type LucideIcon } from 'lucide-react';
import type { Stage } from '@/lib/admin/whatsapp';

export type Tone = 'good' | 'waiting' | 'bad' | 'over' | 'draft' | 'sending';

const LOOKS: Record<Tone, { icon: LucideIcon; color: string }> = {
  good: { icon: CircleCheck, color: 'text-done' },
  waiting: { icon: Hourglass, color: 'text-waiting' },
  bad: { icon: CircleAlert, color: 'text-brick' },
  over: { icon: Check, color: 'text-quiet' },
  draft: { icon: Pencil, color: 'text-quiet' },
  sending: { icon: Send, color: 'text-done' },
};

export const TONE_OF: Record<Stage, Tone> = {
  ready: 'good',
  rejected: 'bad',
  unavailable: 'bad',
  stopped: 'bad',
  checking: 'waiting',
  unclear: 'waiting',
  draft: 'draft',
  sending: 'sending',
  sent: 'over',
};

export function StatusLine({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  const { icon: Icon, color } = LOOKS[tone];
  return (
    <span className={`inline-flex items-start gap-1.5 text-sm font-bold leading-snug ${color}`}>
      <Icon aria-hidden className="mt-px h-4 w-4 shrink-0" strokeWidth={2.5} />
      <span className="min-w-0">{children}</span>
    </span>
  );
}
