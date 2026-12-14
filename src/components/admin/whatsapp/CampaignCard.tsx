import type { CampaignRow, CampaignStatus } from '@/lib/wa-marketing/types';

interface CampaignCardProps {
  campaign: CampaignRow;
  /** The server's mode now, which decides whether a sending campaign can move. */
  serverDryRun: boolean;
  /** The server holds sends back right now. */
  quiet: boolean;
  /** The daily cap is used up, so the server sends nothing for now. */
  capReached: boolean;
  /** A pause or resume of this campaign is running. */
  busy: boolean;
  onAction: (id: number, action: 'pause' | 'resume') => void;
}

const CARD = 'bg-white border-4 border-[#545454] rounded-xl p-4 hard-shadow space-y-3';
const PILL = 'text-sm font-bold rounded-full px-3 py-0.5 border-2 border-[#545454]';
const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#545454]';
const UNKNOWN_EXPLANATION = 'לא התקבלה תשובה מ-Meta. לא נשלח שוב, כדי שאף אחד לא יקבל פעמיים.';
const FAILED_EXPLANATION = 'שליחה נוספת של אותה הודעה תנסה שוב את מי שנכשל, חוץ ממי שהוסר מהרשימה.';

const STATUS_PILL: Record<CampaignStatus, { text: string; tone: string }> = {
  sending: { text: 'בשליחה', tone: 'bg-green-100' },
  paused: { text: 'נעצר', tone: 'bg-amber-100' },
  done: { text: 'הסתיים', tone: 'bg-gray-100' },
};

const ISRAEL_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** `14.12.2026, 12:00`, Israel time. */
function formatCreated(iso: string): string {
  const part = (type: string) => ISRAEL_TIME.formatToParts(new Date(iso)).find((p) => p.type === type)?.value ?? '';
  return `${part('day')}.${part('month')}.${part('year')}, ${part('hour')}:${part('minute')}`;
}

/** Why a sending campaign is not moving, most specific reason first; null when it is. */
function waitingReason({
  campaign,
  serverDryRun,
  quiet,
  capReached,
}: Pick<CampaignCardProps, 'campaign' | 'serverDryRun' | 'quiet' | 'capReached'>): string | null {
  if (campaign.status !== 'sending') return null;
  if (!campaign.dryRun && serverDryRun) return 'מחכה: האתר במצב ניסיון.';
  if (campaign.dryRun && !serverDryRun) return 'קמפיין ניסיון שלא הסתיים. הוא לא ישלח ללקוחות.';
  if (quiet) return 'השליחה תמשיך אחרי שעות השקט.';
  return capReached ? 'הגענו למכסה היומית. השליחה תמשיך אוטומטית כשיתפנה מקום.' : null;
}

export function CampaignCard({ campaign, serverDryRun, quiet, capReached, busy, onAction }: CampaignCardProps) {
  const pill = STATUS_PILL[campaign.status];
  const { counts } = campaign;
  const reason = waitingReason({ campaign, serverDryRun, quiet, capReached });
  const canRetryFailed = campaign.status === 'done' && !campaign.dryRun && counts.failed > 0;
  const rows: Array<[string, number]> = [
    ['ממתינים', counts.waiting],
    campaign.dryRun ? ['ניסיון', counts.trial] : ['נשלחו', counts.sent],
    ['נכשלו', counts.failed],
    ['לא ידוע', counts.unknown],
    ['הוסרו לפני השליחה', counts.skipped],
  ];
  const action = campaign.status === 'sending' ? 'pause' : campaign.status === 'paused' ? 'resume' : null;

  return (
    <article className={CARD} aria-label={campaign.title}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-black">{campaign.title}</h2>
        <span role="status" className={`${PILL} ${pill.tone}`}>
          {pill.text}
        </span>
        {campaign.dryRun && <span className={`${PILL} bg-sky-100`}>ניסיון</span>}
        {action && (
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => onAction(campaign.id, action)}
            className={`ms-auto rounded-full border-2 border-[#545454] bg-white px-4 py-1 font-bold text-[#545454] hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-40 ${FOCUS}`}
          >
            {action === 'pause' ? 'עצירה' : 'המשך'}
          </button>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {rows.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-gray-50 p-2">
            <dt className="text-sm text-gray-600">{label}</dt>
            <dd className="text-xl font-black">{value}</dd>
          </div>
        ))}
      </dl>

      <p className="text-xs text-gray-500">{`נוצר ב-${formatCreated(campaign.createdAt)}`}</p>

      {counts.unknown > 0 && <p className="text-sm text-gray-600">{UNKNOWN_EXPLANATION}</p>}
      {canRetryFailed && <p className="text-sm text-gray-600">{FAILED_EXPLANATION}</p>}
      {campaign.note !== '' && <p className="text-sm font-bold text-gray-700">{campaign.note}</p>}
      {reason && <p className="text-sm font-bold text-amber-800">{reason}</p>}
    </article>
  );
}
