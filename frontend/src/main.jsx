import React from 'react';
import ReactDOM from 'react-dom/client';
import App from '@/app/App';
import '@/styles/index.css';
import { installGlobalErrorReporting } from '@/shared/lib/errorReporting';

installGlobalErrorReporting();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Fatal: Failed to locate HTML root element.');
}

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

