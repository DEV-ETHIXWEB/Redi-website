import type { APIRoute } from 'astro';
import { readFile } from 'node:fs/promises';
import { createDecipheriv } from 'node:crypto';
import path from 'node:path';
import { GUILD_FILES_KEY } from 'astro:env/server';
import { getGuildAccess } from '@/lib/guild-access';
import { MEMBER_FILES, type MemberFile, type MemberFileKey } from '@/lib/guild-files';

export const prerender = false;

/**
 * Member files for the Site Selectors Guild hub, served only to someone the
 * hub itself would let in.
 *
 * Why not public/downloads/: everything under public/ is served by Vercel's
 * CDN before any of this site's code runs (`handle: filesystem` is matched
 * first - see src/middleware.ts), so a file there is open to anyone who has or
 * guesses the URL, Guild member or not. The training deck in particular is
 * member material. These files live in private/guild/, outside public/, are
 * bundled into the server function (`includeFiles` in astro.config.mjs) and
 * leave only through this check.
 *
 * The list of files, and the rule that only listed names can be requested,
 * is in src/lib/guild-files.ts.
 *
 * They ship encrypted. Vercel builds only from git and both repositories are
 * public, so committing the originals would publish the Guild's members-only
 * material to anyone, permanently. What is committed is AES-256-GCM
 * ciphertext; the key lives only in the environment and the plaintext never
 * touches disk here - it is decrypted into memory per request and streamed.
 */

/**
 * Where private/guild/ is at runtime. Locally (`astro dev`, the Node adapter)
 * the working directory is the project root. On Vercel the function runs from
 * its own root, where `includeFiles` places the folder at the same relative
 * path. Both resolve to <cwd>/private/guild.
 */
const FILES_DIR = path.join(process.cwd(), 'private', 'guild-encrypted');

/**
 * Undoes scripts/encrypt-guild-files.mjs: [12-byte IV][16-byte tag][body].
 *
 * GCM authenticates as well as encrypts, so a file altered in the repository
 * throws here instead of being served as corrupt bytes. Returns null on any
 * failure - wrong key, truncated file, tampering - and the caller answers 404
 * rather than leaking which of those it was.
 */
function decrypt(sealed: Buffer, keyHex: string): Buffer | null {
  try {
    const key = Buffer.from(keyHex, 'hex');
    if (key.length !== 32 || sealed.length < 28) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params, cookies, redirect }) => {
  const key = params.file ?? '';
  const entry: MemberFile | undefined = Object.hasOwn(MEMBER_FILES, key)
    ? MEMBER_FILES[key as MemberFileKey]
    : undefined;

  if (!entry) {
    return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
  }

  const access = await getGuildAccess(cookies);
  if (!access.unlocked) {
    // A document link followed from an old email or a shared bookmark: send
    // the person to the hub, which shows whichever way in this environment
    // has (Guild Login, or the shared-password box). An image request has
    // nobody to redirect, so it simply gets nothing.
    return entry.display === 'image'
      ? new Response('Unauthorized', { status: 401, headers: { 'X-Robots-Tag': 'noindex' } })
      : redirect('/site-selectors-guild', 302);
  }

  const notFound = () =>
    new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });

  if (!GUILD_FILES_KEY) return notFound();

  let body: Buffer | null;
  try {
    body = decrypt(await readFile(path.join(FILES_DIR, `${entry.source}.enc`)), GUILD_FILES_KEY);
  } catch {
    return notFound();
  }
  if (!body) return notFound();

  // RFC 6266: an ASCII fallback plus the UTF-8 form, so every browser saves the
  // readable name rather than the URL key.
  const asciiName = entry.downloadName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  const disposition = `${entry.display === 'download' ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(entry.downloadName)}`;

  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      'Content-Type': entry.contentType,
      'Content-Length': String(body.byteLength),
      'Content-Disposition': disposition,
      // `private`: a member's browser may keep it, a shared cache never may,
      // or the next visitor through the same proxy would get it unchecked.
      'Cache-Control': entry.display === 'image' ? 'private, max-age=3600' : 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
};
