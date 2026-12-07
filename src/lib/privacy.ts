import { useCallback, useEffect, useState } from 'react';

// Mode « écran partagé » : on masque les montants pour montrer l'app sans
// dévoiler ses revenus, son épargne ou ses dettes. La préférence reste locale
// à l'appareil, comme le thème.

const STORAGE_KEY = 'libre-hide-amounts';

const listeners = new Set<() => void>();
let hidden: boolean | null = null;

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Lu par les formateurs de montants, y compris hors composant React. */
export function amountsHidden(): boolean {
  if (hidden === null) hidden = readStored();
  return hidden;
}

export function applyAmountsHidden(next: boolean) {
  hidden = next;
  listeners.forEach((listener) => listener());
}

export function setAmountsHidden(next: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
  } catch {
    // navigation privée : la préférence ne sera pas conservée
  }
  applyAmountsHidden(next);
}

export function usePrivacy() {
  const [value, setValue] = useState(amountsHidden);

  useEffect(() => {
    const sync = () => setValue(amountsHidden());
    listeners.add(sync);
    sync();
    return () => {
      listeners.delete(sync);
    };
  }, []);

  // Un autre onglet a basculé le mode : on suit.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) applyAmountsHidden(readStored());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const toggle = useCallback(() => {
    setAmountsHidden(!amountsHidden());
  }, []);

  return { hidden: value, toggle, setHidden: setAmountsHidden };
}
