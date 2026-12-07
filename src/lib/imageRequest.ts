// What a request for a generated picture may carry, and what its failures mean.
// Shared by the browser (src/lib/pictureGeneration.ts) and the server
// (api/generate-image.ts), so both hold the same limits.

export type PictureShape = 'portrait' | 'wide' | 'square';

/**
 * Pixel sizes per shape. Each side is a multiple of 16, which the model needs.
 * Portraits and wide pictures went up from 768×1024 for finer detail (skin,
 * eyes, cloth); they cost about half again as much of the free daily allowance.
 */
export const PICTURE_SHAPES: Record<PictureShape, { width: number; height: number }> = {
  portrait: { width: 1024, height: 1360 },
  wide: { width: 1360, height: 1024 },
  square: { width: 1024, height: 1024 },
};

export const MAX_PICTURE_PROMPT = 2000;
/** The most reference pictures one request sends (the model takes up to four). */
export const MAX_REFERENCES = 4;
/** Reference pictures are shrunk to this long side before they're sent. */
export const REFERENCE_SIDE = 512;
/** Base64 length cap for one reference: about 500 KB of image. */
export const MAX_REFERENCE_CHARS = 700_000;
export const REFERENCE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

export interface ImageReference { data: string; type: string }

/**
 * Which model makes the picture. "main" is FLUX.2 [klein], which takes
 * reference portraits. "backup" is the older FLUX.1 [schnell]: it takes no
 * references and only makes square pictures, but Cloudflare's check lets
 * through pictures it holds back from the main model (a fresh wound, a lost
 * eye), so the app tries it when the main model's picture is held back.
 */
export type ImageModelChoice = 'main' | 'backup';

export interface ImageRequest { prompt: string; references: ImageReference[]; shape: PictureShape; model: ImageModelChoice }

/** Checks a request body, returning the request or what's wrong with it. */
export function checkImageRequest(body: unknown): { ok: true; value: ImageRequest } | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const prompt = typeof b.prompt === 'string' ? b.prompt.trim() : '';
  if (!prompt) return { ok: false, error: 'Say what the picture should show.' };
  if (prompt.length > MAX_PICTURE_PROMPT) return { ok: false, error: `Keep the description under ${MAX_PICTURE_PROMPT} characters.` };

  const shape = (b.shape ?? 'square') as PictureShape;
  if (!(shape in PICTURE_SHAPES)) return { ok: false, error: 'Unknown picture shape.' };

  const raw = b.references ?? [];
  if (!Array.isArray(raw)) return { ok: false, error: 'References must be a list.' };
  if (raw.length > MAX_REFERENCES) return { ok: false, error: `Use at most ${MAX_REFERENCES} reference pictures.` };
  const references: ImageReference[] = [];
  for (const r of raw as Array<Record<string, unknown>>) {
    if (typeof r?.data !== 'string' || !r.data || typeof r.type !== 'string') return { ok: false, error: 'A reference picture is missing its data.' };
    if (!REFERENCE_TYPES.includes(r.type)) return { ok: false, error: 'Reference pictures must be PNG, JPEG or WebP.' };
    if (r.data.length > MAX_REFERENCE_CHARS) return { ok: false, error: 'A reference picture is too large.' };
    references.push({ data: r.data, type: r.type });
  }
  const model: ImageModelChoice = b.model === 'backup' ? 'backup' : 'main';
  if (model === 'backup' && references.length > 0) return { ok: false, error: 'The backup model takes no reference pictures.' };
  return { ok: true, value: { prompt, references, shape, model } };
}

/**
 * Why a picture couldn't be made: the day's free allowance is used up, the
 * model refused the description, the server isn't set up, the request was
 * malformed, or anything else.
 */
export type ImageFailureCode = 'quota' | 'refused' | 'setup' | 'invalid' | 'failed';

/** Sorts a failed call to the image service by its HTTP status and error text. */
export function classifyImageFailure(status: number, message: string): ImageFailureCode {
  if (status === 401 || status === 403) return 'setup';
  if (status === 429 || /daily free allocation|neurons|exceeded .*(quota|allocation)/i.test(message)) return 'quota';
  if (/nsfw|unsafe|safety|flagged|content polic|prohibited/i.test(message)) return 'refused';
  return 'failed';
}

/** What to tell the DM about a failure. `detail` replaces the generic text where it helps. */
export function imageFailureMessage(code: ImageFailureCode, detail?: string): string {
  switch (code) {
    case 'quota': return 'Today’s free pictures are used up. They come back at midnight UTC.';
    case 'refused': return 'The image model turned that down. Try rewording the description.';
    case 'setup': return detail ?? 'Image generation isn’t set up yet. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the server’s environment.';
    case 'invalid': return detail ?? 'That request for a picture wasn’t valid.';
    case 'failed': return `The picture couldn’t be made${detail ? ` (${detail})` : ''}. Try again in a moment.`;
  }
}

/** The used-up message with the reset written in the DM's own time. */
export function quotaMessage(now = new Date()): string {
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const at = reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Today’s free pictures are used up. They come back at ${at}.`;
}

/** The image type from a file's first bytes, or null when it isn't one we keep. */
export function sniffImageType(bytes: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12
    && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
    && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'image/webp';
  return null;
}
