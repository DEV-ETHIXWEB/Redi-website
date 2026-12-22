# Who has been through the Sites form

Before the listings on [Sites](https://www.redisites.com/sites) open, a visitor
gives a name, an email and a reason for browsing. Every one of those is kept.

## Reading them

In WordPress: **Site Enquiries**. Newest first, with the name, the email
(click it to reply) and the reason in the list itself. **Export CSV** above the
list downloads the lot for a spreadsheet or a CRM.

Nothing is public. The records are not on the website, not in search results
and not in the WordPress API; only someone signed in to WordPress can read
them.

## Email alerts

Off to begin with, so nobody's inbox fills up as visitors open the map. To turn
them on, set the `redi_enquiry_notify_email` option to an address — ask us and
it is a one-minute change. Setting it back to empty stops the emails; the saved
list and the export carry on either way.

## How it works

The form on /sites posts to the website, which passes the three fields to
WordPress (`POST /wp-json/ethixweb/v1/site-enquiry`, served by the **REDI Site
Enquiries** plugin). The endpoint is capped at 20 submissions an hour per
visitor so it cannot be flooded.

If WordPress is ever unreachable the visitor still gets into the listings and
the failure is logged for the developers rather than shown as a broken form —
so in that rare case an enquiry is missed rather than the page failing.
