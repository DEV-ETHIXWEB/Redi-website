import { WORDPRESS_API_URL } from 'astro:env/server';

export type EnquiryResult = 'saved' | 'invalid' | 'failed';

/** Long enough for a slow CMS, short enough that nobody is left waiting. */
const TIMEOUT_MS = 8000;

/**
 * Keeps what somebody types into the gate on /sites.
 *
 * The form asks for a name, an email and a reason for browsing before the map
 * opens. This site has no database, so the three values go to WordPress,
 * where the REDI Site Enquiries plugin stores each one as a record the client
 * can read, search and export. See
 * wordpress-plugins/redi-site-enquiries/.
 *
 * Saving never stands between a visitor and the listings. If WordPress is
 * unreachable, or the plugin is not installed yet, the person still gets in
 * and the failure is logged for us rather than shown to them - the gate is an
 * introduction, not a paywall, and a CMS hiccup should not look like a broken
 * form.
 */
export async function recordSiteEnquiry(fields: {
  name: string;
  email: string;
  reason: string;
}): Promise<EnquiryResult> {
  if (!WORDPRESS_API_URL) {
    console.error('[site-enquiry] WORDPRESS_API_URL is not set, so the enquiry was not saved');
    return 'failed';
  }

  const base = WORDPRESS_API_URL.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/wp-json/ethixweb/v1/site-enquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(fields),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    if (!res.ok) {
      // No email address in the log line: these are server logs, not a store
      // of personal data.
      console.error(`[site-enquiry] WordPress answered ${res.status} when saving an enquiry`);
      // 400 means WordPress would not accept the details (its email check is
      // stricter than ours), which the visitor can correct.
      return res.status === 400 ? 'invalid' : 'failed';
    }
    return 'saved';
  } catch (error) {
    console.error('[site-enquiry] could not reach WordPress to save an enquiry', error);
    return 'failed';
  }
}
