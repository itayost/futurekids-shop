'use client';

import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { COUPONS_PATH } from '@/lib/admin/path';
import { CLUB_COUPON_CODE } from '@/lib/club-popup';
import type { Coupon } from '@/lib/coupons';
import { ConfirmStep } from '../ConfirmStep';
import { Ltr } from '../Facts';
import { ERROR } from '../styles';
import { useAction } from '../useAction';
import { useCoupons } from './CouponsProvider';

export function DeleteStep({ coupon, onKeep }: { coupon: Coupon; onKeep: () => void }) {
  const { remove } = useCoupons();
  const { busy, failed, run } = useAction();
  const router = useRouter();

  const confirm = () =>
    run(async () => {
      await remove(coupon);
      router.push(COUPONS_PATH);
    });

  return (
    <>
      {failed && (
        <p role="alert" className={ERROR}>
          הקופון לא נמחק. כדאי לנסות שוב.
        </p>
      )}
      <ConfirmStep
        title={
          <>
            למחוק את <Ltr>{coupon.code}</Ltr>?
          </>
        }
        confirmLabel="למחוק לתמיד"
        keepLabel="לא למחוק"
        icon={Trash2}
        busy={busy}
        onConfirm={confirm}
        onKeep={onKeep}
      >
        {coupon.code === CLUB_COUPON_CODE && (
          <p className="font-bold leading-normal text-ink-strong">
            זה הקוד שמובטח לכל המצטרפים למועדון. מי שכבר קיבל אותו במייל לא יוכל להשתמש בו.
          </p>
        )}
        <p className="leading-normal">
          מי שיקליד את הקוד לא יקבל הנחה, ואי אפשר לשחזר את הקופון. כדי לעצור אותו לזמן מה, מספיק לכבות.
        </p>
      </ConfirmStep>
    </>
  );
}
