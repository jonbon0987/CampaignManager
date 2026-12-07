import { requireAuth } from './_auth.js';
import { generateImage, ImageError } from './_image.js';
import { checkImageRequest, imageFailureMessage } from '../src/lib/imageRequest.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';

// Makes one picture: a portrait, a map, an item or a scene handout. The browser
// writes the description and sends any reference portraits along
// (src/lib/pictureGeneration.ts); this returns the picture as base64.
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const userId = await requireAuth(req, res);
  if (!userId) return;

  const checked = checkImageRequest(req.body);
  if (!checked.ok) return res.status(400).json({ error: checked.error, code: 'invalid' });

  try {
    const { data, type } = await generateImage(checked.value);
    return res.status(200).json({ image: data.toString('base64'), type });
  } catch (err) {
    const code = err instanceof ImageError ? err.code : 'failed';
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`generate-image failed (${code}):`, detail);
    const status = code === 'quota' ? 429 : code === 'setup' ? 503 : code === 'refused' ? 422 : 502;
    const message = code === 'setup' ? detail : code === 'failed' ? imageFailureMessage('failed', detail) : imageFailureMessage(code);
    return res.status(status).json({ error: message, code });
  }
}
