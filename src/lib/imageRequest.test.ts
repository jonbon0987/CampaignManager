import { describe, it, expect } from 'vitest';
import {
  MAX_PICTURE_PROMPT, MAX_REFERENCE_CHARS, checkImageRequest, classifyImageFailure, imageFailureMessage, quotaMessage, sniffImageType,
} from './imageRequest';

describe('checkImageRequest', () => {
  const ref = { data: 'aGVsbG8=', type: 'image/webp' };

  it('accepts a prompt with references and a shape', () => {
    const r = checkImageRequest({ prompt: '  A tavern at dusk ', references: [ref], shape: 'wide' });
    expect(r).toEqual({ ok: true, value: { prompt: 'A tavern at dusk', references: [ref], shape: 'wide', model: 'main' } });
  });

  it('defaults to a square picture with no references', () => {
    const r = checkImageRequest({ prompt: 'A sword' });
    expect(r.ok && r.value).toEqual({ prompt: 'A sword', references: [], shape: 'square', model: 'main' });
  });

  it('asks the backup model only when told to, and without references', () => {
    expect(checkImageRequest({ prompt: 'A sword', model: 'backup' })).toMatchObject({ ok: true, value: { model: 'backup' } });
    expect(checkImageRequest({ prompt: 'A sword', model: 'other' })).toMatchObject({ ok: true, value: { model: 'main' } });
    expect(checkImageRequest({ prompt: 'A sword', model: 'backup', references: [ref] }))
      .toEqual({ ok: false, error: 'The backup model takes no reference pictures.' });
  });

  it.each([
    [{}, 'Say what the picture should show.'],
    [{ prompt: 'x'.repeat(MAX_PICTURE_PROMPT + 1) }, `Keep the description under ${MAX_PICTURE_PROMPT} characters.`],
    [{ prompt: 'x', shape: 'tall' }, 'Unknown picture shape.'],
    [{ prompt: 'x', references: [ref, ref, ref, ref, ref] }, 'Use at most 4 reference pictures.'],
    [{ prompt: 'x', references: [{ data: 'aaa', type: 'image/gif' }] }, 'Reference pictures must be PNG, JPEG or WebP.'],
    [{ prompt: 'x', references: [{ data: 'a'.repeat(MAX_REFERENCE_CHARS + 1), type: 'image/png' }] }, 'A reference picture is too large.'],
    [{ prompt: 'x', references: [{ type: 'image/png' }] }, 'A reference picture is missing its data.'],
  ])('turns down %j', (body, error) => {
    expect(checkImageRequest(body)).toEqual({ ok: false, error });
  });
});

describe('classifyImageFailure', () => {
  it('reads a bad token as setup', () => {
    expect(classifyImageFailure(401, 'Authentication error')).toBe('setup');
    expect(classifyImageFailure(403, '')).toBe('setup');
  });

  it('reads the free allowance running out as quota', () => {
    expect(classifyImageFailure(429, '')).toBe('quota');
    expect(classifyImageFailure(400, '4006: you have used up your daily free allocation of 10,000 neurons')).toBe('quota');
  });

  it('reads a safety refusal as refused', () => {
    expect(classifyImageFailure(400, '3030: Input prompt contains NSFW content')).toBe('refused');
  });

  it('reads anything else as failed', () => {
    expect(classifyImageFailure(500, 'Internal error')).toBe('failed');
  });
});

describe('imageFailureMessage', () => {
  it('names the missing settings when the server isn’t set up', () => {
    expect(imageFailureMessage('setup')).toMatch(/CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN/);
  });

  it('carries the detail of an unexpected failure', () => {
    expect(imageFailureMessage('failed', 'the image service took too long')).toBe('The picture couldn’t be made (the image service took too long). Try again in a moment.');
  });
});

describe('quotaMessage', () => {
  it('gives the reset in local time', () => {
    const now = new Date(Date.UTC(2026, 11, 6, 15, 0));
    const reset = new Date(Date.UTC(2026, 11, 7)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect(quotaMessage(now)).toBe(`Today’s free pictures are used up. They come back at ${reset}.`);
  });
});

describe('sniffImageType', () => {
  it('knows PNG, JPEG and WebP by their first bytes', () => {
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38]))).toBeNull();
  });
});
