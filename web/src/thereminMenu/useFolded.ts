import {useState} from 'react';

// Which of a page's folding sections (MenuChrome's MenuSection) are folded, kept in this browser.

function readFolded(key: string): Record<string, boolean> {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? 'null');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
}

/** Which sections are folded, kept in this browser under key. */
export function useFolded(key: string) {
  const [folded, setFolded] = useState<Record<string, boolean>>(() => readFolded(key));
  const toggle = (id: string, open: boolean) => setFolded(f => {
    const next = {...f, [id]: !open};
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* this visit only */ }
    return next;
  });
  return [folded, toggle] as const;
}
