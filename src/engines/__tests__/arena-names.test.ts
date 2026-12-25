import { describe, expect, it } from 'vitest';
import { shortName } from '../../arena/names';

describe('shortName', () => {
  it.each([
    ['سارة', 'سارة'],
    ['محمد علي', 'محمد علي'],
    ['أحمد محمد عبدالحكيم', 'أحمد محمد'],
    ['عبد الرحمن محمد السيد', 'عبد الرحمن'],
    ['أحمد عبد الرحمن السيد', 'أحمد'],
    ['نور الدين محمد حسن', 'نور الدين محمد'],
    ['أبو بكر علي محمود', 'أبو بكر علي'],
    ['Christopher Alexander', 'Christopher']
  ])('%s', (name, short) => expect(shortName(name)).toBe(short));
});
