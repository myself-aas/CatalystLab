import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

import './index.css';
import './components/mobile-menu.css';
import { installGlobalErrorReporting } from './lib/logger';

installGlobalErrorReporting();

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Failed to find the root element');

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <ErrorBoundary variant="root">
        <App />
      </ErrorBoundary>
    </BrowserRouter>
  </React.StrictMode>
);
