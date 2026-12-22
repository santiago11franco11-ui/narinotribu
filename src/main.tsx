import { Component, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface ErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Error de renderizado recuperado:', error, info.componentStack);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B0E0D] text-[#F3EFE6] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-[#D99B26]/35 bg-[#121715] p-6 text-center space-y-4">
            <h1 className="font-display text-xl font-bold text-[#F3EFE6]">
              Nariño Tribu · Recuperación de vista
            </h1>
            <p className="text-sm text-[#9AA59F] leading-relaxed">
              Ocurrió una interrupción temporal al cargar la vista. Recarga para continuar con normalidad.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-lg bg-[#D99B26] text-[#0B0E0D] text-sm font-semibold hover:bg-[#EAB344] transition-colors"
            >
              Recargar aplicación
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>
);
