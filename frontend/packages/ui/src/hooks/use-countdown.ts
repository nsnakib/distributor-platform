import { useEffect, useState } from 'react';

/** Seconds left until `target` (epoch ms or ISO string), updated every second. */
export const useCountdown = (target: number | string | null | undefined): number => {
  const at = target === null || target === undefined ? null : new Date(target).getTime();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (at === null) return undefined;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      if (current >= at) clearInterval(id);
    };
    const id = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(id);
      clearTimeout(first);
    };
  }, [at]);

  return at === null ? 0 : Math.max(0, Math.ceil((at - now) / 1000));
};
