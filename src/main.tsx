import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { ToastProvider } from './hooks/useAutoDismissError.tsx';
import { PwaInstallProvider } from './hooks/usePwaInstall.tsx';
import './index.css';

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

createRoot(document.getElementById('root')!).render(
  <PwaInstallProvider>
    <ToastProvider>
      <App />
    </ToastProvider>
  </PwaInstallProvider>
);
