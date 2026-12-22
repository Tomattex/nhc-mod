import PlayerDataProvider from './hooks/PlayerDataProvider';
import ThemeInitializer from './themes/ThemeInitializer.jsx';
import App from './App';
import './assets/css/game.css';
import './assets/css/fontello.css'
import { HashRouter } from "react-router-dom";
import AppErrorBoundary from "./features/debug/AppErrorBoundary.jsx";

export default function Root() {
  return (
    <AppErrorBoundary>
      <HashRouter>
        <PlayerDataProvider>
          <ThemeInitializer>
            <App />
          </ThemeInitializer>
        </PlayerDataProvider>
      </HashRouter>
    </AppErrorBoundary>
  );
}
