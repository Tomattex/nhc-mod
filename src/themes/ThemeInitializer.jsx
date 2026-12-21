import { useEffect } from 'react';
import { ThemeProvider, useTheme } from './ThemeContext.jsx';
import { usePlayerData } from '../hooks/usePlayerData.jsx';

// Applies the saved theme when it changes from outside the theme settings: another profile.
function ThemeFollower({ themeId }) {
  const { switchTheme } = useTheme();
  useEffect(() => {
    switchTheme(themeId);
  }, [themeId, switchTheme]);
  return null;
}

/**
 * Bridge component that reads the saved theme ID from player data
 * and passes it into the ThemeProvider as its initial theme.
 * Must be rendered inside PlayerDataProvider.
 */
export default function ThemeInitializer({ children }) {
  const { player } = usePlayerData();
  const themeId = player?.theme || 'classic';
  return (
    <ThemeProvider initialThemeId={themeId}>
      <ThemeFollower themeId={themeId} />
      {children}
    </ThemeProvider>
  );
}
