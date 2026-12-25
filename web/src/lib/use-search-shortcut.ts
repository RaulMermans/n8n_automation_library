'use client';
import { useEffect } from 'react';

/** "/" moves focus to the page's search field, unless the reader is already typing somewhere. */
export function useSearchShortcut(id: string) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
      const el = document.getElementById(id);
      if (!el) return;
      e.preventDefault();
      el.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [id]);
}
