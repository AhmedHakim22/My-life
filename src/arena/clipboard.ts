/** Works inside the tap itself and without a permission, so in-app browsers allow it too. */
function copyNow(text: string): boolean {
  const focused = document.activeElement as HTMLElement | null;
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true; // Keeps the phone keyboard closed.
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px;user-select:text;-webkit-user-select:text';
  document.body.append(box);
  box.focus({ preventScroll: true });
  box.setSelectionRange(0, text.length);
  let done = false;
  try {
    done = document.execCommand('copy');
  } catch {
    // The newer way below is tried next.
  }
  box.remove();
  focused?.focus({ preventScroll: true });
  return done;
}

/** Copies the text and says whether it worked. Call it directly from a tap. */
export async function copyText(text: string): Promise<boolean> {
  if (copyNow(text)) return true;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
