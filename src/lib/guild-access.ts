import type { AstroCookies } from 'astro';
import { SSG_PORTAL_PASSWORD, GUILD_SESSION_SECRET } from 'astro:env/server';
import { readGuildSession, GUILD_COOKIE_NAME, type GuildSession } from '@/lib/guild-session';

/**
 * Who may see the Site Selectors Guild hub, decided in one place.
 *
 * The hub page and the member-file endpoint both ask this, so a file can never
 * be reachable by someone the page itself would turn away. Before this existed
 * the rule lived inline in the page, and the member files were planned for
 * public/downloads/ - which Vercel serves straight off the CDN without running
 * any of this. See src/pages/site-selectors-guild/files/[file].ts.
 *
 * Two ways in, kept side by side during the transition:
 *
 *   - a signed member session (an individual account an administrator
 *     approved in WordPress, see /guild-login and src/lib/guild-session.ts)
 *   - the legacy shared password, remembered as a hash in its own cookie
 *
 * With neither secret configured the hub is open. That matches how every
 * unconfigured environment (local dev, previews) has always behaved; setting
 * either secret closes it.
 */

export const SHARED_PASSWORD_COOKIE = 'redi_members_access';

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export interface GuildAccess {
  unlocked: boolean;
  /** The signed-in member, when access came from an individual account. */
  member: GuildSession | null;
  /** Individual accounts are switched on (GUILD_SESSION_SECRET is set). */
  memberLoginEnabled: boolean;
  /** The legacy shared password is configured. */
  sharedPasswordEnabled: boolean;
}

export async function getGuildAccess(cookies: AstroCookies): Promise<GuildAccess> {
  const sharedPassword = SSG_PORTAL_PASSWORD ?? '';
  const sharedPasswordEnabled = sharedPassword !== '';
  const memberLoginEnabled = Boolean(GUILD_SESSION_SECRET);

  const member = readGuildSession(
    cookies.get(GUILD_COOKIE_NAME)?.value,
    GUILD_SESSION_SECRET ?? '',
  );
  const sharedPasswordOk =
    sharedPasswordEnabled &&
    cookies.get(SHARED_PASSWORD_COOKIE)?.value === (await sha256Hex(sharedPassword));

  return {
    unlocked:
      Boolean(member) || sharedPasswordOk || (!sharedPasswordEnabled && !memberLoginEnabled),
    member,
    memberLoginEnabled,
    sharedPasswordEnabled,
  };
}
