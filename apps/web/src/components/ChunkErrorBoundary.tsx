import { Component, type ReactNode } from 'react';

const RELOAD_FLAG = 'gadpro:chunk-reload-attempted';
const CHUNK_ERROR_PATTERN = /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

function isChunkLoadError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return CHUNK_ERROR_PATTERN.test(message);
}

function clearReloadFlag() {
  try {
    sessionStorage.removeItem(RELOAD_FLAG);
  } catch {
    // sessionStorage indisponible (navigation privée) : ignoré.
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce()) event.preventDefault();
  });
}

function reloadOnce() {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, '1');
  } catch {
    // Sans sessionStorage on ne peut pas garantir une seule tentative : on recharge quand même une fois.
  }
  window.location.reload();
  return true;
}

type State = { failed: boolean };

export class ChunkErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };
  private clearTimer?: ReturnType<typeof setTimeout>;

  componentDidMount() {
    // Si aucune erreur de chunk ne survient peu après le montage, on considère
    // la version chargée comme saine et on réarme le rechargement automatique
    // pour un futur déploiement, sans quoi un échec persistant boucle.
    this.clearTimer = setTimeout(clearReloadFlag, 5000);
  }

  componentWillUnmount() {
    if (this.clearTimer) clearTimeout(this.clearTimer);
  }

  static getDerivedStateFromError(error: unknown) {
    if (isChunkLoadError(error)) return { failed: true };
    throw error;
  }

  componentDidCatch(error: unknown) {
    if (!isChunkLoadError(error)) return;
    if (this.clearTimer) clearTimeout(this.clearTimer);
    if (reloadOnce()) {
      // Rechargement déjà déclenché par reloadOnce(); l'état "failed" n'a plus besoin de s'afficher.
      this.setState({ failed: false });
    }
  }

  render() {
    if (this.state.failed) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center">
          <p className="max-w-md text-sm text-slate-600">
            Une nouvelle version de l'application a été publiée. Rechargez la page pour continuer.
          </p>
          <button
            type="button"
            onClick={() => {
              clearReloadFlag();
              window.location.reload();
            }}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
          >
            Recharger
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
