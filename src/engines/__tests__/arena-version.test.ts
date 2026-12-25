import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newerVersion, openVersion, scriptIn } from '../../arena/version';

const page = (name: string) => `<head><link href="/assets/a.css"><script type="module" crossorigin src="/assets/index-${name}.js"></script></head>`;
const reload = vi.fn();
const answer = (body: string, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, text: async () => body })));

describe('New versions of مِرماح', () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
    vi.stubGlobal('document', { querySelector: () => ({ src: 'https://mirmah.test/assets/index-OLD.js' }) });
    vi.stubGlobal('window', { location: { reload } });
    reload.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads the script of a page', () => {
    expect(scriptIn(page('NEW'))).toBe('/assets/index-NEW.js');
    expect(scriptIn('<h1>Not found</h1>')).toBeNull();
  });

  it('finds a newer version, and never the same one', async () => {
    answer(page('OLD'));
    expect(await newerVersion()).toBeNull();
    answer(page('NEW'));
    expect(await newerVersion()).toBe('/assets/index-NEW.js');
  });

  it('reloads once for a version, so it cannot go round for ever', async () => {
    answer(page('NEW'));
    openVersion((await newerVersion())!);
    expect(reload).toHaveBeenCalledOnce();
    expect(await newerVersion()).toBeNull();
    answer(page('NEWER'));
    expect(await newerVersion()).toBe('/assets/index-NEWER.js');
  });

  it('stays quiet without a connection or with a broken answer', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
    expect(await newerVersion()).toBeNull();
    answer(page('NEW'), false);
    expect(await newerVersion()).toBeNull();
  });
});
