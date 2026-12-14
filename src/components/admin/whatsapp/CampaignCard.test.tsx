// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CampaignRow } from '@/lib/wa-marketing/types';
import { CampaignCard } from './CampaignCard';

afterEach(cleanup);

function campaign(overrides: Partial<CampaignRow> = {}): CampaignRow {
  return {
    id: 4,
    messageId: 2,
    title: 'ספר חדש',
    status: 'sending',
    dryRun: false,
    note: '',
    createdAt: '2026-12-10T10:00:00.000Z',
    settling: false,
    counts: { waiting: 5, sent: 7, trial: 0, failed: 0, unknown: 0, skipped: 2 },
    ...overrides,
  };
}

function setup(
  row: CampaignRow,
  extra: { serverDryRun?: boolean; quiet?: boolean; capReached?: boolean; busy?: boolean } = {},
) {
  const onAction = vi.fn();
  render(
    <CampaignCard
      campaign={row}
      serverDryRun={extra.serverDryRun ?? false}
      quiet={extra.quiet ?? false}
      capReached={extra.capReached ?? false}
      busy={extra.busy ?? false}
      onAction={onAction}
    />,
  );
  return { onAction };
}

describe('CampaignCard', () => {
  it('shows every count, zero included', () => {
    setup(campaign());
    for (const label of ['ממתינים', 'נשלחו', 'נכשלו', 'לא ידוע', 'הוסרו לפני השליחה']) {
      expect(screen.getByText(label)).toBeTruthy();
    }
    expect(screen.queryByText('ניסיון', { selector: 'dt' })).toBeNull();
    const failed = screen.getByText('נכשלו').closest('div')!;
    expect(failed.textContent).toContain('0');
    expect(screen.getByText('נשלחו').closest('div')!.textContent).toContain('7');
  });

  it('labels the sent count "ניסיון" for a trial campaign, and adds the pill', () => {
    setup(campaign({ dryRun: true, counts: { waiting: 0, sent: 0, trial: 9, failed: 0, unknown: 0, skipped: 0 } }), {
      serverDryRun: true,
    });
    expect(screen.getByText('ניסיון', { selector: 'dt' }).closest('div')!.textContent).toContain('9');
    expect(screen.queryByText('נשלחו')).toBeNull();
    expect(screen.getByText('ניסיון', { selector: 'span' })).toBeTruthy();
  });

  it('shows the status pills', () => {
    setup(campaign({ status: 'sending' }));
    expect(screen.getByText('בשליחה')).toBeTruthy();
    cleanup();
    setup(campaign({ status: 'paused' }));
    expect(screen.getByText('נעצר')).toBeTruthy();
    cleanup();
    setup(campaign({ status: 'done' }));
    expect(screen.getByText('הסתיים')).toBeTruthy();
  });

  it('offers "עצירה" on a sending campaign and "המשך" with the note on a paused one', () => {
    const { onAction } = setup(campaign({ status: 'sending' }));
    fireEvent.click(screen.getByRole('button', { name: 'עצירה' }));
    expect(onAction).toHaveBeenCalledWith(4, 'pause');
    cleanup();
    const second = setup(campaign({ status: 'paused', note: 'נעצר ידנית.' }));
    expect(screen.getByText('נעצר ידנית.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'המשך' }));
    expect(second.onAction).toHaveBeenCalledWith(4, 'resume');
  });

  it('offers nothing on a finished campaign', () => {
    setup(campaign({ status: 'done' }));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('disables its button while busy', () => {
    setup(campaign(), { busy: true });
    expect((screen.getByRole('button', { name: 'עצירה' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains unknown results as text when there are some', () => {
    setup(campaign({ counts: { waiting: 0, sent: 0, trial: 0, failed: 0, unknown: 3, skipped: 0 } }));
    expect(screen.getByText('לא התקבלה תשובה מ-Meta. לא נשלח שוב, כדי שאף אחד לא יקבל פעמיים.')).toBeTruthy();
    cleanup();
    setup(campaign());
    expect(screen.queryByText(/לא התקבלה תשובה מ-Meta/)).toBeNull();
  });

  it('says a real sending campaign waits while the server is in dry run', () => {
    setup(campaign({ dryRun: false }), { serverDryRun: true, quiet: true });
    expect(screen.getByText('מחכה: האתר במצב ניסיון.')).toBeTruthy();
    expect(screen.queryByText('השליחה תמשיך אחרי שעות השקט.')).toBeNull();
  });

  it('says an unfinished trial campaign will not reach anybody once the server sends for real', () => {
    setup(campaign({ dryRun: true }), { serverDryRun: false, quiet: true });
    expect(screen.getByText('קמפיין ניסיון שלא הסתיים. הוא לא ישלח ללקוחות.')).toBeTruthy();
    expect(screen.queryByText('השליחה תמשיך אחרי שעות השקט.')).toBeNull();
  });

  it('says a sending campaign continues after quiet hours', () => {
    setup(campaign(), { quiet: true });
    expect(screen.getByText('השליחה תמשיך אחרי שעות השקט.')).toBeTruthy();
  });

  it('shows no waiting line for a campaign in the server mode outside quiet hours, or a paused one', () => {
    setup(campaign());
    expect(screen.queryByText(/מחכה|השליחה תמשיך|לא ישלח/)).toBeNull();
    cleanup();
    setup(campaign({ status: 'paused', dryRun: false }), { serverDryRun: true, quiet: true });
    expect(screen.queryByText(/מחכה|השליחה תמשיך/)).toBeNull();
  });

  describe('when the daily cap is reached', () => {
    const CAP = 'הגענו למכסה היומית. השליחה תמשיך אוטומטית כשיתפנה מקום.';

    it('says why a sending campaign waits, in a real run and in a trial', () => {
      setup(campaign(), { capReached: true });
      expect(screen.getByText(CAP)).toBeTruthy();
      cleanup();
      setup(campaign({ dryRun: true }), { capReached: true, serverDryRun: true });
      expect(screen.getByText(CAP)).toBeTruthy();
    });

    it('gives the more specific reason when there is one, and says nothing on a campaign that is not sending', () => {
      setup(campaign(), { capReached: true, quiet: true });
      expect(screen.getByText('השליחה תמשיך אחרי שעות השקט.')).toBeTruthy();
      expect(screen.queryByText(CAP)).toBeNull();
      cleanup();
      setup(campaign(), { capReached: true, serverDryRun: true });
      expect(screen.getByText('מחכה: האתר במצב ניסיון.')).toBeTruthy();
      expect(screen.queryByText(CAP)).toBeNull();
      cleanup();
      for (const status of ['paused', 'done'] as const) {
        setup(campaign({ status }), { capReached: true });
        expect(screen.queryByText(CAP)).toBeNull();
        cleanup();
      }
    });
  });

  describe('what another send does for the people who failed', () => {
    const AGAIN = 'שליחה נוספת של אותה הודעה תנסה שוב את מי שנכשל, חוץ ממי שהוסר מהרשימה.';
    const counts = { waiting: 0, sent: 7, trial: 0, failed: 2, unknown: 0, skipped: 0 };

    it('is said once on a finished real campaign with failures', () => {
      setup(campaign({ status: 'done', counts }));
      expect(screen.getAllByText(AGAIN)).toHaveLength(1);
    });

    it('is not said without failures, on a trial, or before the campaign is finished', () => {
      const rows = [
        campaign({ status: 'done', counts: { ...counts, failed: 0 } }),
        campaign({ status: 'done', dryRun: true, counts }),
        campaign({ status: 'sending', counts }),
        campaign({ status: 'paused', counts }),
      ];
      for (const row of rows) {
        setup(row);
        expect(screen.queryByText(AGAIN)).toBeNull();
        cleanup();
      }
    });
  });

  it('shows when the campaign was created, in Israel time', () => {
    setup(campaign({ createdAt: '2026-12-10T10:00:00.000Z' }));
    expect(screen.getByText('נוצר ב-10.12.2026, 12:00')).toBeTruthy();
    cleanup();
    setup(campaign({ createdAt: '2026-07-01T21:30:00.000Z' }));
    expect(screen.getByText('נוצר ב-02.07.2026, 00:30')).toBeTruthy();
  });
});
