import { useEffect, useState } from 'react';

const CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF'] as const;
type Labels = Record<(typeof CODES)[number], string>;
const QWERTY: Labels = { KeyW: 'W', KeyA: 'A', KeyS: 'S', KeyD: 'D', KeyQ: 'Q', KeyE: 'E', KeyR: 'R', KeyF: 'F' };

/**
 * Shortcuts use physical keys; this shows them as printed on the user's keyboard
 * (ZQSD on AZERTY) when the browser exposes the layout.
 */
export function useKeyLabels(): Labels {
  const [labels, setLabels] = useState<Labels>(QWERTY);
  useEffect(() => {
    const keyboard = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    keyboard?.getLayoutMap?.().then((map) => {
      setLabels(Object.fromEntries(CODES.map((code) => [code, (map.get(code) ?? QWERTY[code]).toUpperCase()])) as Labels);
    }).catch(() => undefined);
  }, []);
  return labels;
}
