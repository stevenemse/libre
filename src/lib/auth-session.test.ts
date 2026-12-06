import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';
import { readInitialSession } from './auth-session';

const session = { access_token: 'jeton' } as Session;

describe('readInitialSession', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renvoie la session quand Supabase répond', async () => {
    await expect(readInitialSession(async () => ({ data: { session } }))).resolves.toBe(session);
  });

  it('rend la main sans session quand l’appel échoue', async () => {
    await expect(
      readInitialSession(async () => {
        throw new Error('réseau indisponible');
      })
    ).resolves.toBeNull();
  });

  it('rend la main après le délai si Supabase ne répond jamais', async () => {
    vi.useFakeTimers();
    const never = (() => new Promise(() => {})) as unknown as () => Promise<{
      data: { session: Session | null };
    }>;

    const promise = readInitialSession(never, 1000);
    await vi.advanceTimersByTimeAsync(1000);

    await expect(promise).resolves.toBeNull();
  });

  it('ne laisse pas la promesse de délai traîner une fois la session lue', async () => {
    vi.useFakeTimers();
    await expect(readInitialSession(async () => ({ data: { session } }), 5000)).resolves.toBe(session);
    expect(vi.getTimerCount()).toBe(0);
  });
});
