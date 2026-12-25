'use client';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Reader preferences, stored on <html data-*> (set before paint by the inline script in app/layout.tsx) and in localStorage. */
export const PREFS = {
  theme: { label: 'Theme', options: [['night', 'Night'], ['day', 'Day']] },
  text: { label: 'Text size', options: [['normal', 'Normal'], ['large', 'Large'], ['larger', 'Largest']] },
  fx: { label: 'Visual effects', options: [['on', 'On'], ['off', 'Off']] },
} as const;
type Pref = keyof typeof PREFS;

const EVENT = 'archive-prefs';
const subscribe = (cb: () => void) => { window.addEventListener(EVENT, cb); return () => window.removeEventListener(EVENT, cb); };
const usePref = (key: Pref) => useSyncExternalStore(subscribe, () => document.documentElement.dataset[key] ?? PREFS[key].options[0][0], () => PREFS[key].options[0][0]);

function setPref(key: Pref, value: string) {
  document.documentElement.dataset[key] = value;
  try { localStorage.setItem(`archive-${key}`, value); } catch { /* storage blocked: the choice lasts for this page */ }
  window.dispatchEvent(new Event(EVENT));
}

function PrefGroup({ name }: { name: Pref }) {
  const value = usePref(name);
  return (
    <fieldset className="facet">
      <legend>{PREFS[name].label}</legend>
      <div className="segmented">
        {PREFS[name].options.map(([v, label]) => (
          <label key={v}><input type="radio" name={`pref-${name}`} value={v} checked={value === v} onChange={() => setPref(name, v)} />{label}</label>
        ))}
      </div>
    </fieldset>
  );
}

export function DisplaySettings() {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      const d = ref.current;
      if (!d?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        d.open = false;
        d.querySelector('summary')?.focus();
      } else if (!d.contains(e.target as Node)) d.open = false;
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => { document.removeEventListener('keydown', close); document.removeEventListener('pointerdown', close); };
  }, []);
  return (
    <details ref={ref} className="display">
      <summary>Display</summary>
      <div className="display__panel">
        {(Object.keys(PREFS) as Pref[]).map((k) => <PrefGroup key={k} name={k} />)}
      </div>
    </details>
  );
}
