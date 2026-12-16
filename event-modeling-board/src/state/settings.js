import { useCallback, useEffect, useState } from 'react';

const SETTINGS_KEY = 'event-model-board-settings';
const DEFAULTS = { alwaysMcp: false };

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
    return { alwaysMcp: saved?.alwaysMcp === true };
  } catch (error) {
    console.warn('Could not load board settings', error);
    return DEFAULTS;
  }
}

// Global board settings (R16): kept in localStorage, not in the board.
export function useBoardSettings() {
  const [settings, setSettings] = useState(load);
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.warn('Could not save board settings', error);
    }
  }, [settings]);
  const update = useCallback((change) => setSettings((current) => ({ ...current, ...change })), []);
  return [settings, update];
}
