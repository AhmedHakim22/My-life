const LINK = /https?:|www\.|\b(wa|t|bit)\.(me|ly)\b|\.(com|net|org)\b|[^\s@]@[^\s@]+\.[^\s@]/i;

/**
 * True for a phone number, a link or an email. The database refuses them by the same rule
 * (`private.arena_has_contact`); this one only answers sooner.
 */
export function hasContact(text: string): boolean {
  const plain = text.normalize('NFKC').replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6f0));
  // Anything between the digits other than letters is ignored, so "010-12 34.." is still a number.
  return LINK.test(plain) || /\d{7}/.test(plain.replace(/[^a-zA-Zء-غف-ي0-9]/g, ''));
}
