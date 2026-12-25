const COMMON = ['112233', '123321', 'password', 'passw0rd', 'qwerty', 'azerty', 'asdfgh', 'zxcvbn', 'iloveyou', 'welcome', 'admin', 'letmein', 'abc123', 'mermah', 'mirmah', 'masaar', 'مرماح', 'مسار', 'محمد', 'ahmed', 'mohamed', 'allah', 'egypt'];

/** True for passwords that are among the first anyone tries. Length does more than symbols, so symbols are not asked for. */
export function isEasyPassword(password: string, email = ''): boolean {
  const text = password.toLowerCase();
  // 111111, 121212 and 123123.
  if (new Set(text).size < 3 || /^(.+)\1+$/.test(text)) return true;
  // 12345678, 87654321 and abcdefgh: every step is the same.
  const steps = new Set([...text].slice(1).map((letter, i) => letter.charCodeAt(0) - text.charCodeAt(i)));
  if (steps.size === 1) return true;
  const name = email.split('@')[0].trim().toLowerCase();
  // What is left after taking out the known part has to be worth something on its own.
  return [...COMMON, ...(name.length >= 4 ? [name] : [])].some(part => text.includes(part) && text.replaceAll(part, '').length < 5);
}
