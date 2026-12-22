import { WORDPRESS_API_URL } from 'astro:env/server';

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
}): Promise<boolean> {
  if (!WORDPRESS_API_URL) return false;

  const base = WORDPRESS_API_URL.replace(/\/+$/, '');
  try {
    const res = await fetch(`${base}/wp-json/ethixweb/v1/site-enquiry`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(fields),
    });

    if (!res.ok) {
      // No email address in the log line: these are server logs, not a store
      // of personal data.
      console.error(`[site-enquiry] WordPress answered ${res.status} when saving an enquiry`);
      return false;
    }
    return true;
  } catch (error) {
    console.error('[site-enquiry] could not reach WordPress to save an enquiry', error);
    return false;
  }
}
