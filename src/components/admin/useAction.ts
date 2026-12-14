import { useRef, useState } from 'react';

// One action at a time, with what a button needs to show: that it is working,
// or that it did not go through.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // Two presses in a row do it once.
  const isUnderWay = useRef(false);

  const run = async (work: () => Promise<void>) => {
    if (isUnderWay.current) return;
    isUnderWay.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      console.error('Admin action failed:', error);
      setFailed(true);
    } finally {
      isUnderWay.current = false;
      setBusy(false);
    }
  };

  return { busy, failed, run };
}
