import type { APIRoute } from 'astro';
import { GUILD_COOKIE_NAME } from '@/lib/guild-session';
import { SHARED_PASSWORD_COOKIE } from '@/lib/guild-access';

export const prerender = false;

/**
 * Signs a member out of the Site Selectors Guild hub.
 *
 * POST only, from the Sign Out button on the hub. A GET that signs people out
 * can be triggered by any page that embeds the URL as an image; a cross-site
 * POST is refused by the Origin check below for the same reason as the login
 * form.
 *
 * Both cookies go: the member session and the legacy shared-password cookie,
 * so "Sign out" means signed out whichever way the person came in.
 */
export const POST: APIRoute = ({ request, cookies, redirect, url }) => {
  const origin = request.headers.get('origin');
  if (origin !== null && origin !== url.origin) {
    return new Response('Request could not be verified.', { status: 403 });
  }

  cookies.delete(GUILD_COOKIE_NAME, { path: '/' });
  cookies.delete(SHARED_PASSWORD_COOKIE, { path: '/' });
  return redirect('/guild-login?signed-out=1', 303);
};

/** Someone typing the URL lands on the login page rather than an error. */
export const GET: APIRoute = ({ redirect }) => redirect('/guild-login', 302);
