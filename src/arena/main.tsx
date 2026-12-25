import React from 'react';
import ReactDOM from 'react-dom/client';
import { ArenaApp } from './ArenaApp';
import { arenaHome } from './api';
import { ErrorBoundary } from '../components/ErrorBoundary';
import '@fontsource-variable/alexandria/index.css';
import '../index.css';

// Friends' page. It must never import the store, the local database or the plan data.
const { hostname, hash } = window.location;
if (import.meta.env.MODE !== 'mermah' && hostname.endsWith('.vercel.app')) {
  // مِرماح moved to its own address. A browser keeps the vault for one address only, so everyone must use the same one.
  window.location.replace(arenaHome() + hash);
} else {
  // Keeps the page on the phone, so it opens without a connection.
  if (import.meta.env.MODE === 'mermah' && 'serviceWorker' in navigator)
    window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(e => console.warn('مِرماح will not open offline:', e)));
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <ArenaApp />
      </ErrorBoundary>
    </React.StrictMode>
  );
}
