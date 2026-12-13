'use client';

import { useEffect, useState } from 'react';

/**
 * The clock for a view that hides what has started (the Lean and Mispriced tables): null on the first render (the server's
 * and the first client render agree, and React's purity rule keeps `Date.now()` out of render), then the time, read again
 * every `everyMs` (a minute) so a game drops off as it kicks off.
 */
export function useNow(everyMs = 60 * 1000) {
  const [now, setNow] = useState(null);
  useEffect(() => {
    const read = () => setNow(Date.now());
    const first = setTimeout(read, 0);   // read after the first paint, never in render nor straight in the effect
    const id = setInterval(read, everyMs);
    return () => { clearTimeout(first); clearInterval(id); };
  }, [everyMs]);
  return now;
}
