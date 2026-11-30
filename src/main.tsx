import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/dm-sans/opsz.css';
import '@fontsource-variable/fredoka/index.css';
import '@fontsource/ibm-plex-mono/600.css';
import './styles/tokens.css';
import './styles/theme-light.css';
import './styles/base.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
