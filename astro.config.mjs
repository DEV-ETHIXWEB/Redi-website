// @ts-check
import { defineConfig, envField } from 'astro/config';

import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';

import vercel from '@astrojs/vercel';
import node from '@astrojs/node';
import { readdirSync } from 'node:fs';

// The Vercel adapter's packaging step requires symlink permissions that
// Windows dev machines typically lack; use the Node adapter for local builds.
const isVercel = Boolean(process.env.VERCEL);

// Site Selectors Guild member files, as encrypted blobs.
//
// Outside public/ on purpose - anything in public/ is served by the CDN to
// anyone - and read at request time by
// src/pages/site-selectors-guild/files/[file].ts once it has checked the
// visitor is a member. Vercel only ships files the bundle names, so these have
// to be listed explicitly or every download 404s there.
//
// Encrypted because both GitHub repositories are public and Vercel builds only
// from git: the plaintext in private/guild/ is gitignored, and what ships is
// AES-256-GCM ciphertext that is useless without GUILD_FILES_KEY. Regenerate
// with scripts/encrypt-guild-files.mjs.
const GUILD_FILES = readdirSync(new URL('./private/guild-encrypted/', import.meta.url))
  .filter((name) => name.endsWith('.enc'))
  .map((name) => `./private/guild-encrypted/${name}`);

// https://astro.build/config
export default defineConfig({
  site: 'https://www.redisites.com',

  // TEMPORARY, FOR THE PRE-LAUNCH PASSWORD GATE. Remove this line at launch.
  //
  // The gate lives in src/middleware.ts, and Astro middleware only runs for
  // routes that are rendered on demand. Verified against the generated Vercel
  // output: `handle: filesystem` is matched before the middleware function, so
  // with the default static output every prerendered page (home, about,
  // approach, contact, legal, register, the article pages) is served straight
  // off the CDN and never reaches the gate. Rendering on demand is what puts
  // every page behind it.
  //
  // Vercel's own Password Protection would cover static assets too, but on
  // their Pro plan it is a $150/month add-on, so this is the no-cost route.
  //
  // Reverting is this one line: delete it and the site goes back to being
  // fully static, exactly as it was. `getStaticPaths()` in
  // src/pages/updates/[slug].astro is deliberately left in place for that
  // reason — it is ignored (with a build warning) while this is set, and the
  // route falls back to looking the post up from `Astro.params.slug`, which it
  // already did.
  // Renders every route on demand, which is what puts the whole site behind
  // the password gate in src/middleware.ts: Astro middleware does not run for
  // prerendered pages, and Vercel matches `handle: filesystem` before the
  // function, so with the default static output the gate would cover only the
  // three routes that already opt out of prerendering.
  //
  // This was enabled once before and took /legal and every /updates/[slug]
  // article to a 500 (and did the same thing as ISR in ec33bdf). Root cause,
  // from the Vercel function logs the client supplied: ERR_REQUIRE_ESM, with
  // sanitize-html require()ing htmlparser2@12, which is ESM-only. Those two
  // routes are the only ones that call sanitizeRichText. Fixed by pinning
  // htmlparser2 to the dual CJS/ESM v10 — see pnpm-workspace.yaml.
  //
  // Reverting is still this one line if anything else surfaces.
  output: 'server',
  trailingSlash: 'never',
  integrations: [
    react(),
    sitemap({
      // Exclude the auth-shell routes: each already sets `noindex` in its
      // <BaseLayout> meta tags (see src/pages/{sign-in,register,forgot-password,set-password}.astro),
      // so listing them in the sitemap sent a contradictory signal to
      // search engines. Keep this filter's route list in sync with the
      // `noindex` prop on those pages if either changes.
      // The Guild routes are member-only and noindex as well.
      filter: (page) =>
        ![
          'sign-in',
          'register',
          'forgot-password',
          'set-password',
          'guild-login',
          'members',
          'site-selectors-guild',
        ].some((route) => page.endsWith(`/${route}`)),
    }),
  ],

  vite: {
    plugins: [tailwindcss()],
  },

  image: {
    remotePatterns: [{ protocol: 'https' }],
  },

  env: {
    schema: {
      // Headless WordPress origin. Unset -> every src/services/wordpress/*
      // service falls back to src/content/seed/*.json. See .env.example and
      // docs/WORDPRESS_INTEGRATION.md for the full contract.
      WORDPRESS_API_URL: envField.string({ context: 'server', access: 'secret', optional: true }),
      // Shared password gating /members (see src/pages/members.astro) — the
      // Site Selectors Guild-only LOIS map. Unset -> the gate is a no-op and
      // /members stays public, so every environment that hasn't configured
      // this keeps working exactly as before rather than silently locking
      // everyone out.
      SSG_PORTAL_PASSWORD: envField.string({
        context: 'server',
        access: 'secret',
        optional: true,
      }),
      // Signs the Site Selectors Guild member session cookie (see
      // src/lib/guild-session.ts). Unset -> member login is switched off and
      // the guild login page says so, rather than handing out sessions that
      // anybody could forge. Generate with:
      //   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
      GUILD_SESSION_SECRET: envField.string({
        context: 'server',
        access: 'secret',
        optional: true,
      }),
      // Decrypts the Guild member files (see
      // src/pages/site-selectors-guild/files/[file].ts). They ship as
      // ciphertext because both GitHub repositories are public; without this
      // key the committed bytes are useless, and the member downloads return
      // 404 rather than serving anything. Generate with:
      //   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
      GUILD_FILES_KEY: envField.string({
        context: 'server',
        access: 'secret',
        optional: true,
      }),
      // Pre-launch gate over the WHOLE site (see src/middleware.ts). Unset ->
      // no gate at all, so local dev and any environment that has not set it
      // behave exactly as before rather than locking everyone out. Set it on
      // the client's Vercel project to turn the gate on; delete it at launch.
      SITE_PASSWORD: envField.string({
        context: 'server',
        access: 'secret',
        optional: true,
      }),
    },
  },

  adapter: isVercel ? vercel({ includeFiles: GUILD_FILES }) : node({ mode: 'standalone' }),
});
