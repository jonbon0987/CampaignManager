// Pictures the assistant has made for its staged cards, kept in memory until
// the card is applied. A card paints its picture as soon as it's staged, so the
// DM sees it before applying; Apply then keeps that same picture instead of
// making another. Keyed by what was asked for, so a card and its Apply agree.
// Nothing here survives a reload: Apply then simply paints a fresh picture.

import { useSyncExternalStore } from 'react';
import { generatePicture, type PictureRequest, type PictureSubject } from './pictureGeneration';

export interface PictureEntry {
  state: 'painting' | 'done' | 'failed';
  blob?: Blob;
  url?: string;
  /** Whose pictures went along as references. */
  used?: PictureSubject[];
  /** Made by the backup model, without references, after Cloudflare held back the main one. */
  backup?: boolean;
  error?: string;
}

const entries = new Map<string, PictureEntry>();
const running = new Map<string, Promise<PictureEntry>>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach(l => l());

function set(key: string, entry: PictureEntry) {
  const old = entries.get(key);
  if (old?.url && old.url !== entry.url) URL.revokeObjectURL(old.url);
  entries.set(key, entry);
  notify();
}

export function pictureKey(req: PictureRequest): string {
  return JSON.stringify([req.prompt, req.style, req.shape, req.framing ?? null, req.subjects.map(p => p.id)]);
}

export function peekPicture(key: string): PictureEntry | undefined {
  return entries.get(key);
}

/**
 * Paints the picture for `req`, unless one is already made or being made.
 * `again` makes a new one in place of what's there (Try again).
 */
export function paintPicture(req: PictureRequest, again = false): Promise<PictureEntry> {
  const key = pictureKey(req);
  const busy = running.get(key);
  if (busy) return busy;
  const have = entries.get(key);
  if (have?.state === 'done' && !again) return Promise.resolve(have);

  set(key, { ...have, state: 'painting', error: undefined });
  const job = generatePicture(req)
    .then(({ blob, used, backup }) => {
      const entry: PictureEntry = { state: 'done', blob, used, backup, url: URL.createObjectURL(blob) };
      set(key, entry);
      return entry;
    })
    .catch((err: unknown) => {
      // A failed Try again keeps the picture it had, with the reason beside it.
      const error = err instanceof Error ? err.message : String(err);
      const prev = entries.get(key);
      const entry: PictureEntry = prev?.blob ? { ...prev, state: 'done', error } : { state: 'failed', error };
      set(key, entry);
      return entry;
    })
    .finally(() => running.delete(key));
  running.set(key, job);
  return job;
}

/** The picture to keep for `req`: the one already painted, or a new one. Throws when none can be made. */
export async function takePicture(req: PictureRequest): Promise<Blob> {
  const entry = await paintPicture(req);
  if (entry.state !== 'done' || !entry.blob) throw new Error(entry.error ?? 'the picture couldn’t be made');
  return entry.blob;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => { listeners.delete(l); };
};

/** The picture for a key, kept up to date as it's painted. */
export function usePicture(key: string | null): PictureEntry | undefined {
  return useSyncExternalStore(subscribe, () => (key ? entries.get(key) : undefined));
}
