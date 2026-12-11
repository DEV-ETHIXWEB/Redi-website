# Writing a news post (Latest Updates)

Every post on [Latest Updates](https://www.redisites.com/updates) is written in
WordPress. No developer is needed for a new post: the page template takes care
of the layout.

## Two kinds of post

| You want to…                                           | Fill in                                                                   |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Publish an article on this site (e.g. a press release) | The body, as below. Leave **External URL** empty.                         |
| Link to coverage on someone else's site                | **External URL** only. No article page is made; the card opens that link. |

## Writing an article

In WordPress: **Posts > Add New**.

| Field in WordPress                        | Where it shows                                                                                                                                         |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Title**                                 | The headline, and the card on Latest Updates.                                                                                                          |
| **Body** (the block editor)               | The article. Headings, paragraphs, links, bold, italic, lists, quotes, tables, dividers and images with captions are all styled.                       |
| **Excerpt** (sidebar)                     | The italic subtitle under the headline, and the description Google and LinkedIn show. One or two sentences.                                            |
| **Featured image** (sidebar)              | The large image at the top of the article. Any shape works: photos fill the frame, logos sit whole in the centre. 1920 x 1030 px is ideal for a photo. |
| **Tags** (sidebar)                        | The category line above the headline. Put **Press** first to keep it in the Press filter.                                                              |
| **Post Details (REDI) > Author / Byline** | The byline, e.g. _REDI Sites Team_.                                                                                                                    |
| **Post Details (REDI) > Hero Image**      | Optional. Replaces the featured image at the top of the article only.                                                                                  |
| **Post Details (REDI) > Source**          | Optional. For a write-up of someone else's coverage: adds an "Originally published by" link.                                                           |
| **Publish date**                          | The date shown on the post and used to order Latest Updates.                                                                                           |

The page adds the reading time, share buttons (LinkedIn, email, copy link) and
three more recent posts automatically.

### Tips

- Use **Heading** blocks (H2 or H3) for section titles such as _About REDI
  Sites_ or _Media Contact_, not bold text, so they are styled and read as
  headings.
- For an address block such as a media contact, press **Shift + Enter**
  between lines to keep them together.
- Always fill in an image's **Alt text** in the block sidebar.
- Video embeds (YouTube etc.) are not shown inside articles. Link to the video
  instead.

## The first post

_REDI Sites Unveils New Site Search Capabilities in Partnership with Strata
Platforms_ (1 December 2026) is the model: subtitle as the excerpt, the
dateline in bold, _About Strata Platforms_, _About REDI Sites_ and _Media
Contact_ as H3 headings, and the REDI Sites x Strata logo lockup as the
featured image (`public/images/blog/redi-strata-partnership.webp`). Its exact
content is in `src/content/seed/blog-posts.json`.
