'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { CouponTerms } from '@/lib/admin/coupons';
import { createCoupon, deleteCoupon, editCoupon, fetchCoupons, switchCoupon } from '@/lib/admin/coupons-api';
import type { Coupon } from '@/lib/coupons';
import { useLoaded } from '../useLoaded';

// The changes throw when they did not go through.
interface CouponsContextValue {
  // null until the first load ends.
  coupons: Coupon[] | null;
  now: Date;
  loadFailed: boolean;
  reload: () => Promise<void>;
  // false when the code is already taken.
  create: (code: string, terms: CouponTerms) => Promise<boolean>;
  edit: (coupon: Coupon, terms: CouponTerms) => Promise<void>;
  setActive: (coupon: Coupon, active: boolean) => Promise<void>;
  remove: (coupon: Coupon) => Promise<void>;
  // What just happened, for the list to say.
  notice: string | null;
  setNotice: (notice: string | null) => void;
}

const CouponsContext = createContext<CouponsContextValue | null>(null);

export function useCoupons(): CouponsContextValue {
  const value = useContext(CouponsContext);
  if (!value) throw new Error('useCoupons needs a CouponsProvider');
  return value;
}

// What the list announced belongs to the list: a screen that opens after it
// starts without it.
export function useFreshNotice() {
  const { setNotice } = useCoupons();
  useEffect(() => setNotice(null), [setNotice]);
}

const replace = (coupon: Coupon) => (coupons: Coupon[]) =>
  coupons.map((other) => (other.id === coupon.id ? coupon : other));

export function CouponsProvider({ children }: { children: React.ReactNode }) {
  const { data: coupons, now, loadFailed, reload, guarded, show } = useLoaded(fetchCoupons);
  const [notice, setNotice] = useState<string | null>(null);

  // Saves a change to a coupon that exists. When that fails the answer may be
  // all that was lost, or the coupon is gone, so look at where things stand.
  const save = useCallback(
    async (work: Promise<Coupon>) => {
      try {
        const coupon = await guarded(work);
        void show(replace(coupon));
        return coupon;
      } catch (error) {
        void reload();
        throw error;
      }
    },
    [guarded, show, reload]
  );

  const create = useCallback(
    async (code: string, terms: CouponTerms) => {
      const coupon = await guarded(createCoupon(code, terms));
      if (!coupon) return false;
      void show((others) => [coupon, ...others]);
      setNotice(`הקופון ${coupon.code} נוצר ופועל`);
      return true;
    },
    [guarded, show]
  );

  const edit = useCallback(
    async ({ id }: Coupon, terms: CouponTerms) => {
      const { code } = await save(editCoupon(id, terms));
      setNotice(`הקופון ${code} עודכן`);
    },
    [save]
  );

  const setActive = useCallback(
    async ({ id }: Coupon, active: boolean) => {
      await save(switchCoupon(id, active));
    },
    [save]
  );

  const remove = useCallback(
    async ({ id, code }: Coupon) => {
      await guarded(deleteCoupon(id));
      void show((all) => all.filter((other) => other.id !== id));
      setNotice(`הקופון ${code} נמחק`);
    },
    [guarded, show]
  );

  const value = useMemo(
    () => ({ coupons, now, loadFailed, reload, create, edit, setActive, remove, notice, setNotice }),
    [coupons, now, loadFailed, reload, create, edit, setActive, remove, notice]
  );

  return <CouponsContext value={value}>{children}</CouponsContext>;
}
