import { describe, it, expect, vi, beforeEach } from 'vitest';

const generate = vi.hoisted(() => vi.fn());
vi.mock('./pictureGeneration', () => ({ generatePicture: generate }));

import { paintPicture, peekPicture, pictureKey, takePicture } from './pictureCache';
import type { PictureRequest } from './pictureGeneration';

let n = 0;
const request = (): PictureRequest => ({ prompt: `Vex at the docks ${++n}`, style: 'painted', shape: 'portrait', subjects: [] });
const made = (text: string) => ({ blob: new Blob([text], { type: 'image/png' }), used: [] });

describe('pictureCache', () => {
  beforeEach(() => {
    generate.mockReset();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:${Math.random()}`), revokeObjectURL: vi.fn() }));
  });

  it('paints a picture once, however many times it’s asked for', async () => {
    generate.mockResolvedValue(made('one'));
    const req = request();
    await Promise.all([paintPicture(req), paintPicture(req)]);
    await paintPicture(req);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(peekPicture(pictureKey(req))?.state).toBe('done');
  });

  it('keeps the picture that was shown, rather than making another', async () => {
    generate.mockResolvedValue(made('shown'));
    const req = request();
    await paintPicture(req);
    expect(await (await takePicture(req)).text()).toBe('shown');
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('makes a new one on Try again, and keeps the old one if that fails', async () => {
    const req = request();
    generate.mockResolvedValueOnce(made('first')).mockRejectedValueOnce(new Error('Today’s free pictures are used up.'));
    await paintPicture(req);
    const entry = await paintPicture(req, true);
    expect(entry.state).toBe('done');
    expect(entry.error).toBe('Today’s free pictures are used up.');
    expect(await entry.blob!.text()).toBe('first');
  });

  it('throws when no picture could be made', async () => {
    generate.mockRejectedValue(new Error('The image model turned that down.'));
    await expect(takePicture(request())).rejects.toThrow('The image model turned that down.');
  });
});
