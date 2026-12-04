import { Share, SquarePlus } from 'lucide-react';

/** "Installer sur l'écran d'accueil" card (3b). iOS Safari has no install prompt API → manual steps. */
export function InstallGuide({ onClose }: { onClose?: () => void }) {
  return (
    <section className="install" aria-label="Installer sur l'écran d'accueil" data-testid="install-guide">
      <div className="install__head">
        <b className="install__title">Installer sur l'écran d'accueil</b>
        {onClose && (
          <button type="button" className="link-btn link-btn--muted" onClick={onClose}>
            Fermer
          </button>
        )}
      </div>
      <div className="install__text">Dans Safari : touche Partager, puis « Sur l'écran d'accueil ».</div>
      <ol className="install__steps">
        <li>
          <Share size={18} aria-hidden /> Partager
        </li>
        <li aria-hidden>→</li>
        <li>
          <SquarePlus size={18} aria-hidden /> Sur l'écran d'accueil
        </li>
      </ol>
    </section>
  );
}
