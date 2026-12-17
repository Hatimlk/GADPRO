import { useEffect, useState, useSyncExternalStore } from 'react';
import { Download, Share, SquarePlus, X } from 'lucide-react';
import { useApp } from '@/lib/AppContext';
import { canPromptInstall, isIos, isStandalone, promptInstall, subscribeInstall } from '@/lib/pwa';

const DISMISS_KEY = 'progad-install-dismissed-at';
const DISMISS_DAYS = 30;

function recentlyDismissed() {
  try {
    const at = Number(localStorage.getItem(DISMISS_KEY));
    return Number.isFinite(at) && Date.now() - at < DISMISS_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** Invite discrète, uniquement sur téléphone/tablette, une fois connecté. */
export function InstallAppPrompt() {
  const { currentUser } = useApp();
  const installable = useSyncExternalStore(subscribeInstall, canPromptInstall, () => false);
  const [hidden, setHidden] = useState(() => isStandalone() || recentlyDismissed());
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);
  const [ios] = useState(isIos);

  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');
    const update = () => { if (media.matches) setHidden(true); };
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  if (!currentUser || hidden || !touch || (!installable && !ios)) return null;

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch { /* navigation privée */ }
    setHidden(true);
  };

  return <div role="dialog" aria-labelledby="install-title"
    className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+12px)] z-[60] mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-4 text-slate-800 shadow-[0_12px_32px_rgba(16,24,40,0.18)]">
    <div className="flex items-start gap-3">
      <img src="/icons/icon-192.png" alt="" className="size-11 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p id="install-title" className="text-sm font-semibold">Installer l'application PROGAD</p>
        {ios
          ? <p className="mt-1 text-[13px] leading-5 text-slate-600">
              Touchez <Share className="inline size-4 align-[-3px] text-blue-600" aria-label="Partager" /> puis
              « Sur l'écran d'accueil » <SquarePlus className="inline size-4 align-[-3px] text-slate-500" aria-hidden="true" />.
            </p>
          : <p className="mt-1 text-[13px] leading-5 text-slate-600">Accès direct depuis l'écran d'accueil, en plein écran.</p>}
      </div>
      <button type="button" onClick={dismiss} aria-label="Fermer" className="-m-1 rounded-lg p-1 text-slate-400 hover:bg-slate-100">
        <X className="size-5" />
      </button>
    </div>
    {!ios && <button type="button" onClick={() => { void promptInstall().then((accepted) => { if (accepted) setHidden(true); }); }}
      className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white">
      <Download className="size-4" /> Installer
    </button>}
  </div>;
}
