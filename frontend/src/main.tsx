/// <reference types="vite/client" />
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import { App } from './app/App.js';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {import.meta.env.MODE === 'mock' && <div className="orbit-sandbox" role="status">Local mock API · Test data resets on restart</div>}
    <App />
  </StrictMode>,
);
