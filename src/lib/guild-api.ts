import { WORDPRESS_API_URL } from 'astro:env/server';

/**
 * Talks to the REDI Guild Access plugin, which owns the member accounts.
 *
 * Nothing about members is stored on this site. WordPress holds the accounts,
 * hashes the passwords, sends the set-password email and provides the admin
 * screen where access is approved. These two calls are the whole interface.
 *
 * Both return a plain result rather than throwing, because every caller is a
 * form handler whose job is to render a message either way.
 */

export type GuildResult<T> = { ok: true; data: T } | { ok: false; message: string };

const GENERIC_FAILURE =
  'We could not reach the member system just now. Please try again in a moment.';

async function post<T>(path: string, body: Record<string, string>): Promise<GuildResult<T>> {
  if (!WORDPRESS_API_URL) {
    return { ok: false, message: GENERIC_FAILURE };
  }

  const base = WORDPRESS_API_URL.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
    });

    const payload = (await res.json().catch(() => null)) as
      (T & { code?: string; message?: string }) | { code?: string; message?: string } | null;

    if (!res.ok) {
      /*
        Only messages our own plugin wrote are shown to a visitor. Everything
        WordPress says is written for developers: with the plugin not yet
        installed this endpoint 404s and WordPress answers "No route was found
        matching the URL and request method", which was appearing under the
        password box. Our errors are tagged `redi_guild_*`; anything else - a
        404, a PHP notice, a WP Engine error page - becomes the generic line.
      */
      const ours =
        payload &&
        typeof payload.code === 'string' &&
        payload.code.startsWith('redi_guild_') &&
        typeof payload.message === 'string' &&
        payload.message.length < 200;

      return { ok: false, message: ours ? payload.message! : GENERIC_FAILURE };
    }

    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, message: GENERIC_FAILURE };
  }
}

/** Records a request for access. Resolves the same way whether or not the address is known. */
export function requestGuildAccess(name: string, email: string) {
  return post<{ ok: boolean }>('/wp-json/ethixweb/v1/guild/request-access', { name, email });
}

/** Verifies a member's credentials. Only an approved member succeeds. */
export function authenticateGuildMember(email: string, password: string) {
  return post<{ ok: boolean; email: string; name: string }>('/wp-json/ethixweb/v1/guild/login', {
    email,
    password,
  });
}
