/**
 * Picture generation, the way api/_ai.ts does text.
 *
 * Pictures come from Cloudflare Workers AI, FLUX.2 [klein] 4B, which runs free on
 * the Workers Free plan (10,000 Neurons a day: roughly 60 pictures). On that
 * plan a request past the day's allowance fails instead of being billed, so
 * this can't cost anything. Reference pictures (a character's portrait) go in
 * as input_image_0..3 so the model keeps the character's look.
 *
 * When Cloudflare's check holds back a picture from that model, the browser
 * asks again with model "backup", the older FLUX.1 [schnell]: no references,
 * square only, but it lets through what the main model's check doesn't.
 *
 * IMAGE_MOCK=1 returns a plain made-up picture without calling Cloudflare, for
 * development and end-to-end runs that shouldn't spend the day's allowance.
 */

import './_env.js';
import { deflateSync } from 'node:zlib';
import {
  PICTURE_SHAPES, classifyImageFailure, imageFailureMessage, sniffImageType,
  type ImageFailureCode, type ImageRequest,
} from '../src/lib/imageRequest.js';

export const IMAGE_MODEL = process.env.IMAGE_MODEL || '@cf/black-forest-labs/flux-2-klein-4b';
export const BACKUP_IMAGE_MODEL = process.env.IMAGE_BACKUP_MODEL || '@cf/black-forest-labs/flux-1-schnell';

export class ImageError extends Error {
  constructor(public code: ImageFailureCode, message: string, public status?: number) {
    super(message);
    this.name = 'ImageError';
  }
}

export const imageMockEnabled = () => /^(1|true)$/i.test(process.env.IMAGE_MOCK ?? '');

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export async function generateImage(req: ImageRequest): Promise<{ data: Buffer; type: string }> {
  if (imageMockEnabled()) return { data: mockPicture(req), type: 'image/png' };

  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!account || !token) throw new ImageError('setup', imageFailureMessage('setup'));

  const backup = req.model === 'backup';
  let body: FormData | string;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (backup) {
    // FLUX.1 [schnell] takes JSON with a prompt and up to 8 steps, and always makes 1024×1024.
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({ prompt: req.prompt, steps: 8 });
  } else {
    const { width, height } = PICTURE_SHAPES[req.shape];
    const form = new FormData();
    form.append('prompt', req.prompt);
    form.append('width', String(width));
    form.append('height', String(height));
    req.references.forEach((r, i) => {
      form.append(`input_image_${i}`, new Blob([Buffer.from(r.data, 'base64')], { type: r.type }), `reference-${i}.${EXT[r.type] ?? 'png'}`);
    });
    body = form;
  }

  let res: Response;
  try {
    res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/ai/run/${backup ? BACKUP_IMAGE_MODEL : IMAGE_MODEL}`, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(55_000),
    });
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new ImageError('failed', timedOut ? 'the image service took too long' : 'couldn’t reach the image service');
  }

  const text = await res.text();
  let reply: { success?: boolean; errors?: Array<{ code?: number; message?: string }>; result?: { image?: string }; image?: string } | null = null;
  try { reply = JSON.parse(text); } catch { /* not JSON: use the raw text below */ }

  if (!res.ok || reply?.success === false) {
    const detail = reply?.errors?.map(e => [e.code, e.message].filter(Boolean).join(': ')).join('; ') || text.slice(0, 300) || res.statusText;
    const code = classifyImageFailure(res.status, detail);
    const message = code === 'setup'
      ? 'Cloudflare turned down the API token. Check that CLOUDFLARE_API_TOKEN has Workers AI permission and CLOUDFLARE_ACCOUNT_ID is right.'
      : detail;
    throw new ImageError(code, message, res.status);
  }

  const b64 = reply?.result?.image ?? reply?.image;
  if (typeof b64 !== 'string' || !b64) throw new ImageError('failed', 'the image service sent back no picture');
  const data = Buffer.from(b64, 'base64');
  return { data, type: sniffImageType(data) ?? 'image/png' };
}

// ── A stand-in picture for IMAGE_MOCK ────────────────────────────────────────
// A small PNG in the picture's shape: a two-colour wash picked from the prompt,
// with one dark band per reference picture so a test can see they were sent.

function mockPicture(req: ImageRequest): Buffer {
  const { width, height } = PICTURE_SHAPES[req.model === 'backup' ? 'square' : req.shape];
  const w = width / 8, h = height / 8;
  let hash = 0;
  for (const ch of req.prompt) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const top = [60 + (hash & 0x7f), 40 + ((hash >> 7) & 0x5f), 30 + ((hash >> 14) & 0x3f)];
  const bottom = [20, 16, 12];
  const bands = req.references.length;

  const rows = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const t = y / (h - 1);
    const inBand = bands > 0 && Math.floor((y / h) * (bands * 2 + 1)) % 2 === 1;
    const row = y * (w * 3 + 1);
    rows[row] = 0; // no filter
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) {
        const v = top[c] * (1 - t) + bottom[c] * t;
        rows[row + 1 + x * 3 + c] = Math.round(inBand ? v * 0.45 : v);
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
