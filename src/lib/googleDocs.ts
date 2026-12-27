// Google Docs links, for the document import and the assistant's chat. The server fetches a doc's text
// export from Google, so it takes only the document id from the link the DM
// pastes, checks it, and builds the request itself: the request goes to
// docs.google.com, for that one document, and nowhere else.

const DOC_ID = /^[A-Za-z0-9_-]{10,200}$/;

/** The document id in a Google Docs link, or null when the link isn't one. */
export function googleDocId(link: string): string | null {
  let url: URL;
  try { url = new URL(link.trim()); } catch { return null; }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.hostname !== 'docs.google.com') return null;
  const id = /^\/document\/(?:u\/\d+\/)?d\/([^/]+)/.exec(url.pathname)?.[1];
  return id && DOC_ID.test(id) ? id : null;
}

/** Where Google serves a document's plain text. */
export function googleDocExportUrl(id: string): string {
  return `https://docs.google.com/document/d/${encodeURIComponent(id)}/export?format=txt`;
}

const SHARE_FIRST = 'In Google Docs, share it as "Anyone with the link", then try again.';

/** The doc's own title, from the file name Google gives its export; null when there isn't one. */
export function googleDocTitle(contentDisposition: string | null): string | null {
  // filename*= carries the title as written; plain filename= has its spaces and accents dropped.
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(contentDisposition ?? '')?.[1];
  if (!encoded) return null;
  try { return decodeURIComponent(encoded.trim()).replace(/\.txt$/i, '').trim() || null; } catch { return null; }
}

/** Server only: fetch a linked doc's title and plain text. Throws a message the DM can act on. */
export async function fetchGoogleDoc(link: string): Promise<{ title: string | null; text: string }> {
  // Only the checked document id comes from the link; the request is always to Google.
  const id = googleDocId(link);
  if (!id) throw new Error('That doesn’t look like a Google Docs link.');

  const res = await fetch(googleDocExportUrl(id));
  if (res.status === 404) throw new Error('Google couldn’t find that doc. Check the link, then try again.');
  if (!res.ok) throw new Error(`Couldn’t read that Google Doc (HTTP ${res.status}). ${SHARE_FIRST}`);
  // A doc that isn't shared can answer with Google's sign-in page, which must not be read as the doc.
  if (!/^text\/plain\b/i.test(res.headers.get('content-type') ?? '')) {
    throw new Error(`That Google Doc isn’t shared, so we can’t read it. ${SHARE_FIRST}`);
  }
  return { title: googleDocTitle(res.headers.get('content-disposition')), text: await res.text() };
}
