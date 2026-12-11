/**
 * The member files on the Site Selectors Guild hub, and the URL for each.
 *
 * Served by src/pages/site-selectors-guild/files/[file].ts, which checks the
 * visitor may see the hub before sending anything. The files themselves are
 * in private/guild/ - not public/, which the CDN serves to anyone.
 *
 * Only names listed here can be requested. The URL segment is a key, never a
 * path, so nothing outside this list can be reached by editing the URL.
 *
 * To replace a file: overwrite it in private/guild/ under the same name.
 * To add one: put it there and add an entry below.
 */

export interface MemberFile {
  /** File name in private/guild/. */
  source: string;
  /** Name the browser saves it as. */
  downloadName: string;
  contentType: string;
  /**
   * `download` saves the file. `view` opens it in the browser (the PDF guide,
   * which the copy says to "View"). `image` is shown on the hub page itself.
   */
  display: 'download' | 'view' | 'image';
  /** Shown beside the link, e.g. "Word, 455 KB". */
  label: string;
}

export const MEMBER_FILES = {
  'client-introduction-email.docx': {
    source: 'redi-sites-client-introduction-email.docx',
    downloadName: 'REDI Sites Client Introduction Email.docx',
    contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    display: 'download',
    label: 'Word document, 454 KB',
  },
  'member-training.pptx': {
    source: 'redi-sites-ssg-member-training.pptx',
    downloadName: 'REDI Sites SSG Member Training.pptx',
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    display: 'download',
    label: 'PowerPoint, 3.5 MB',
  },
  'document-guide-2026.pdf': {
    source: 'redi-sites-document-guide-2026.pdf',
    downloadName: 'REDI Sites Document Guide 2026.pdf',
    contentType: 'application/pdf',
    display: 'view',
    label: 'PDF, 452 KB',
  },
  'redi-sites-logos.zip': {
    source: 'redi-sites-logos.zip',
    downloadName: 'REDI Sites Logos.zip',
    contentType: 'application/zip',
    display: 'download',
    label: 'ZIP, 305 KB',
  },
  'terminology-guide.webp': {
    source: 'terminology-guide.webp',
    downloadName: 'REDI Sites Terminology Guide.webp',
    contentType: 'image/webp',
    display: 'image',
    label: 'Image',
  },
  'before-you-share.webp': {
    source: 'before-you-share.webp',
    downloadName: 'Before You Share Site Information.webp',
    contentType: 'image/webp',
    display: 'image',
    label: 'Image',
  },
  'logo-horizontal.webp': {
    source: 'logo-horizontal.webp',
    downloadName: 'REDI Sites Horizontal Logo.webp',
    contentType: 'image/webp',
    display: 'image',
    label: 'Image',
  },
  'logo-stacked.webp': {
    source: 'logo-stacked.webp',
    downloadName: 'REDI Sites Stacked Logo.webp',
    contentType: 'image/webp',
    display: 'image',
    label: 'Image',
  },
} satisfies Record<string, MemberFile>;

export type MemberFileKey = keyof typeof MEMBER_FILES;

export function memberFileUrl(key: MemberFileKey): string {
  return `/site-selectors-guild/files/${key}`;
}
