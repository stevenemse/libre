import type { Session } from '@supabase/supabase-js';

/**
 * Lit la session locale sans jamais bloquer l'application.
 *
 * `supabase.auth.getSession()` peut rester en attente (ou échouer) quand le
 * serveur est injoignable : au-delà du délai, on rend la main sans session
 * plutôt que de laisser l'utilisateur sur l'écran de chargement.
 */
export async function readInitialSession(
  getSession: () => Promise<{ data: { session: Session | null } }>,
  timeoutMs = 8000
): Promise<Session | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    return await Promise.race([
      getSession()
        .then(({ data }) => data.session ?? null)
        .catch(() => null),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
