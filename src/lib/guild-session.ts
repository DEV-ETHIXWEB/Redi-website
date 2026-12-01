import { createHmac, timingSafeEqual, randomBytes } from 'node:crypto';

/**
 * Signed session for an approved Site Selectors Guild member.
 *
 * There is no database on this site, so the session has to carry its own
 * claims and prove they were not edited. The cookie holds
 * `base64url(payload).base64url(hmac)` — the member's email, display name and
 * an expiry, signed with a server-held secret. Nothing secret is inside it:
 * the signature is what makes it trustworthy, not obscurity.
 *
 * The secret never reaches the browser, so a visitor cannot mint a session,
 * extend their own expiry, or change whose name is in it without the
 * signature failing.
 *
 * Passwords are never stored here, nor anywhere on this site. WordPress holds
 * the accounts and does the password check; this records only that the check
 * already succeeded. See wordpress-plugins/redi-guild-access/.
 */

export interface GuildSession {
  email: string;
  name: string;
  /** Unix seconds. Checked on every read, so an old cookie cannot be replayed. */
  expires: number;
}

/** Seven days: long enough not to nag a returning member, short enough to lapse. */
export const GUILD_SESSION_MAX_AGE = 60 * 60 * 24 * 7;

export const GUILD_COOKIE_NAME = 'redi_guild_session';

const b64url = (buf: Buffer) => buf.toString('base64url');

function sign(payload: string, secret: string): string {
  return b64url(createHmac('sha256', secret).update(payload).digest());
}

/** Builds a signed cookie value for a member who has just authenticated. */
export function createGuildSession(
  session: Omit<GuildSession, 'expires'>,
  secret: string,
  now = Date.now(),
): string {
  const payload: GuildSession = {
    email: session.email,
    name: session.name,
    expires: Math.floor(now / 1000) + GUILD_SESSION_MAX_AGE,
  };
  const encoded = b64url(Buffer.from(JSON.stringify(payload), 'utf8'));
  return `${encoded}.${sign(encoded, secret)}`;
}

/**
 * Returns the session a cookie proves, or null.
 *
 * Null for every failure — malformed, wrong signature, expired, not valid
 * JSON, missing fields. A caller only ever has to ask "is there a session",
 * and nothing partially-trusted can leak through.
 */
export function readGuildSession(
  cookie: string | undefined,
  secret: string,
  now = Date.now(),
): GuildSession | null {
  if (!cookie || !secret) return null;

  const dot = cookie.lastIndexOf('.');
  if (dot <= 0) return null;

  const encoded = cookie.slice(0, dot);
  const provided = cookie.slice(dot + 1);
  const expected = sign(encoded, secret);

  // Constant-time: a length-or-content comparison on a signature leaks how
  // much of a forgery was right, which is enough to forge one byte at a time.
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const { email, name, expires } = parsed as Record<string, unknown>;
  if (typeof email !== 'string' || typeof name !== 'string' || typeof expires !== 'number') {
    return null;
  }
  if (expires * 1000 <= now) return null;

  return { email, name, expires };
}

/** A secret to put in the environment, for the setup instructions. */
export function suggestGuildSecret(): string {
  return randomBytes(32).toString('hex');
}
