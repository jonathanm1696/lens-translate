import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : 'Something went wrong.' };
  }

  render() {
    if (this.state.message) {
      return (
        <div className="grid min-h-dvh place-items-center bg-ink px-6 text-center text-paper">
          <div className="max-w-sm">
            <p className="text-xl font-semibold">Lens Translate hit a problem.</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">{this.state.message}</p>
            <button type="button" className="mt-5 h-11 rounded-full bg-mint px-5 font-semibold text-ink" onClick={() => window.location.reload()}>
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Boundary>
      <App />
    </Boundary>
  </StrictMode>,
);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, {
      scope: import.meta.env.BASE_URL,
    }).catch((error: unknown) => {
      console.warn('Service worker registration failed', error);
    });
  });
}
