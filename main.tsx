import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider } from './i18n/I18nProvider';
import { ToastProvider } from './ui/Toast';
import { AuthProvider } from './lib/auth';
import '@fontsource-variable/space-grotesk';
import '@fontsource-variable/oxanium';
import './index.css';
import './data/conversions';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      <AuthProvider>
        <ToastProvider>
          <App />
        </ToastProvider>
      </AuthProvider>
    </I18nProvider>
  </StrictMode>,
);
