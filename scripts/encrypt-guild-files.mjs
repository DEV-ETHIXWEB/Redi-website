#!/usr/bin/env node
/**
 * Encrypts the Site Selectors Guild member files so they can live in the
 * repository without being readable from it.
 *
 * Why this exists
 * ---------------
 * Vercel builds only from git, so a file the member route serves has to be
 * committed. But both GitHub repositories are PUBLIC, so committing the files
 * as they are would publish the Guild's members-only material to anyone, and
 * permanently - git history keeps it even after a delete. That would defeat
 * the login the whole hub exists for.
 *
 * So the repository carries ciphertext. AES-256-GCM under a key that lives
 * only in the environment (GUILD_FILES_KEY), so the bytes in the public repo
 * are useless on their own, and the route decrypts in memory for a member who
 * has already been authorised.
 *
 * Usage
 * -----
 *   GUILD_FILES_KEY=<64 hex chars> node scripts/encrypt-guild-files.mjs
 *
 * Generate a key once with:
 *   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
 *
 * Run this whenever a file in private/guild/ changes, then commit
 * private/guild-encrypted/. The plaintext folder stays gitignored.
 */

import { readdir, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createCipheriv, randomBytes, createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const SOURCE = path.join(root, 'private/guild');
const TARGET = path.join(root, 'private/guild-encrypted');

const keyHex = process.env.GUILD_FILES_KEY;
if (!keyHex || !/^[0-9a-f]{64}$/i.test(keyHex)) {
  console.error('GUILD_FILES_KEY must be 64 hex characters (32 bytes).');
  console.error(
    "Generate one:  node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
  );
  process.exit(1);
}
const key = Buffer.from(keyHex, 'hex');

/**
 * Layout: [12-byte IV][16-byte auth tag][ciphertext].
 * GCM so a tampered file fails to decrypt rather than returning wrong bytes.
 * A fresh random IV per file per run - reusing one under the same key is the
 * one mistake that breaks GCM outright.
 */
function encrypt(plaintext) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

await rm(TARGET, { recursive: true, force: true });
await mkdir(TARGET, { recursive: true });

const files = (await readdir(SOURCE)).filter((f) => !f.startsWith('.'));
if (files.length === 0) {
  console.error(`No files in ${path.relative(root, SOURCE)}`);
  process.exit(1);
}

console.log(`\nEncrypting ${files.length} member files\n`);
for (const name of files) {
  const plaintext = await readFile(path.join(SOURCE, name));
  const sealed = encrypt(plaintext);
  await writeFile(path.join(TARGET, `${name}.enc`), sealed);
  const digest = createHash('sha256').update(plaintext).digest('hex').slice(0, 12);
  console.log(
    `  ${name.padEnd(44)} ${String(Math.round(plaintext.length / 1024)).padStart(5)}KB  sha ${digest}`,
  );
}
console.log(`\n  -> ${path.relative(root, TARGET)}  (commit this)`);
console.log('  -> private/guild/ stays gitignored\n');
