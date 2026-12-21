import { useLayoutEffect } from 'react';
import { ThemeProvider } from './ThemeContext.jsx';
import { usePlayerData } from '../hooks/usePlayerData.jsx';
import { activeCustomCss, setSavedCustomCss } from './customCss.js';

/**
 * Bridge component that reads the saved theme ID from player data
 * and passes it into the ThemeProvider as its initial theme.
 * Must be rendered inside PlayerDataProvider.
 */
export default function ThemeInitializer({ children }) {
  const { player } = usePlayerData();
  const customCss = player?.customCss;
  // The player's custom CSS: before the first paint, and again whenever it changes (also when the
  // whole player data is replaced, e.g. by another profile).
  useLayoutEffect(() => {
    setSavedCustomCss(activeCustomCss(customCss));
  }, [customCss]);
  return (
    <ThemeProvider initialThemeId={player?.theme || 'classic'}>
      {children}
    </ThemeProvider>
  );
}
