const LONG = 14;
const STARTS = ['عبد', 'أبو', 'ابو', 'أم', 'ام', 'ابن', 'آل'];
const ENDS = ['الدين', 'الله', 'الإسلام', 'الاسلام'];

/** A long name becomes its first one or two parts. A compound such as «عبد الرحمن» is one part. */
export function shortName(name: string): string {
  if (name.length <= LONG) return name;
  const parts: string[] = [];
  let joinNext = false;
  for (const word of name.trim().split(/\s+/)) {
    if (parts.length > 0 && (joinNext || ENDS.includes(word))) parts[parts.length - 1] += ` ${word}`;
    else parts.push(word);
    joinNext = STARTS.includes(word);
  }
  const two = parts.slice(0, 2).join(' ');
  return two.length <= LONG ? two : parts[0];
}
