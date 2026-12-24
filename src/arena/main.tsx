import React from 'react';
import ReactDOM from 'react-dom/client';
import { ArenaApp } from './ArenaApp';
import '../index.css';

// Friends' page. It must never import the store, the local database or the plan data.
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ArenaApp />
  </React.StrictMode>
);
