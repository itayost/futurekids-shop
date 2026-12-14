import { useState } from 'react';

// One action at a time, with what a button needs to show: that it is working,
// or that it did not go through.
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      console.error('Admin action failed:', error);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return { busy, failed, run };
}
