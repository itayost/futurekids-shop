import { useEffect, useRef } from 'react';

// Whether the screen is still open. A late answer must not move her from the
// screen she went to.
export function useIsHere() {
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  return isHere;
}
