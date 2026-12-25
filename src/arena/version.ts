const RELOADED_FOR = 'mermah_reloaded_for';

/** The main script's name changes with every version. */
export const scriptIn = (page: string): string | null => page.match(/<script[^>]+src="(\/assets\/[^"]+\.js)"/)?.[1] ?? null;

/** The main script of the page that is open. Empty while developing. */
export function runningScript(): string {
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src]');
  return script ? new URL(script.src).pathname : '';
}

/**
 * The script of a newer version than the one running, or null. A page kept open, or an app on the home screen,
 * would otherwise stay on the old one for days.
 */
export async function newerVersion(): Promise<string | null> {
  const running = runningScript();
  if (!running) return null;
  try {
    const answer = await fetch('/', { cache: 'no-store' });
    const script = answer.ok ? scriptIn(await answer.text()) : null;
    // Reloading once for a version is enough. A page the browser kept must not reload for ever.
    return script && script !== running && sessionStorage.getItem(RELOADED_FOR) !== script ? script : null;
  } catch {
    return null; // No connection. The next look will tell.
  }
}

export function openVersion(script: string): void {
  sessionStorage.setItem(RELOADED_FOR, script);
  window.location.reload();
}
