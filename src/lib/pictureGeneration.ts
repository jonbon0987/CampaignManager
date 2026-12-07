// Generated pictures: what a record's picture should show, which pictures go
// along as references (portraits so PCs and NPCs keep their look, a place's
// own picture so it looks like itself), and the call that makes the picture
// (api/generate-image.ts) and keeps it (the entity-images bucket).

import { EntityImages } from './db';
import { shrinkImage } from './images';
import { authHeaders } from './apiClient';
import { mdToPlain, refRegex } from './slashMarkdown';
import {
  MAX_PICTURE_PROMPT, MAX_REFERENCES, REFERENCE_SIDE, REFERENCE_TYPES, quotaMessage,
  type ImageReference, type PictureShape,
} from './imageRequest';
import type { Item, Location, NPC, PlayerCharacter, Scene, Session } from './database.types';

export type { PictureShape } from './imageRequest';

export type PictureKind = 'npc' | 'pc' | 'location' | 'item' | 'scene' | 'session';
export type PictureStyleId = 'realistic' | 'painted' | 'high-fantasy' | 'ink' | 'watercolor' | 'map';

/**
 * The looks a picture can have. Realistic is the default for everything but
 * maps. Its words were tried on the model: without "medieval" and "nothing
 * modern" it put people in hoodies on modern streets, and without the film
 * makeup line it turned down every photoreal half-orc (fine when painted).
 */
export const PICTURE_STYLES: { id: PictureStyleId; label: string; words: string }[] = [
  { id: 'realistic', label: 'Realistic', words: 'Photorealistic, like a still from a live-action medieval fantasy film, set in a medieval fantasy world: handmade period clothing of wool, leather and linen, nothing modern; non-human folk are actors in practical film makeup and prosthetics. Real materials with true-to-life texture. Shot on a full-frame camera with a prime lens, soft natural light, sharp focus, shallow depth of field.' },
  { id: 'painted', label: 'Painted', words: 'Painted fantasy illustration, rich color, dramatic lighting, fine detail.' },
  { id: 'high-fantasy', label: 'High fantasy', words: 'Epic high fantasy art: heroic and luminous, glowing magic in the air, a grand sweeping backdrop, vivid saturated color, polished fine detail.' },
  { id: 'ink', label: 'Ink sketch', words: 'Pen-and-ink sketch with a light wash, on aged paper.' },
  { id: 'watercolor', label: 'Watercolor', words: 'Loose watercolor painting, soft edges, muted fantasy palette.' },
  { id: 'map', label: 'Old map', words: 'Hand-drawn fantasy map seen from above, ink and faded color on aged parchment, no lettering or labels.' },
];

/**
 * How close a portrait is framed. Left to itself the model often makes a
 * portrait a full-length figure, which is tiny in a portrait slot, so PC and
 * NPC portraits start at head and shoulders.
 */
export type PictureFraming = 'close' | 'full';

export const PICTURE_FRAMINGS: { id: PictureFraming; label: string; words: string }[] = [
  { id: 'close', label: 'Head and shoulders', words: 'Close-up head-and-shoulders portrait: only the head, neck and shoulders in the frame, cropped at the upper chest, the face large and clear.' },
  { id: 'full', label: 'Full body', words: 'Full-length figure, shown from head to toe with the setting around them.' },
];

/** Someone or somewhere that can be in a picture, with the picture that shows their look. */
export interface PictureSubject {
  id: string;
  kind: 'pc' | 'npc' | 'location';
  name: string;
  /** A few words on who or what they are, for the model: "half-orc ranger", "tavern". */
  note?: string;
  /** A PC's or NPC's portrait, or a place's own picture (an entity-images path). */
  image: string | null;
}

/** What a new picture should show, before the DM edits it. */
export interface PictureBrief {
  kind: PictureKind;
  prompt: string;
  style: PictureStyleId;
  shape: PictureShape;
  /** How close a PC or NPC portrait is framed; other pictures leave it to the description. */
  framing?: PictureFraming;
  /** The record's own id when it's a PC, NPC or place: its own picture is the first reference. */
  selfId?: string;
  /** PCs, NPCs and places in the picture, by id. */
  subjectIds: string[];
}

export type PictureTarget =
  | { kind: 'npc'; record: Pick<NPC, 'id' | 'name' | 'role' | 'description'> }
  | { kind: 'pc'; record: Pick<PlayerCharacter, 'id' | 'character_name' | 'race' | 'class' | 'background'> }
  | { kind: 'location'; record: Pick<Location, 'name' | 'location_type' | 'region' | 'description'> & { id?: string } }
  | { kind: 'item'; record: Pick<Item, 'name' | 'item_type' | 'rarity' | 'description'> }
  | { kind: 'scene'; record: Pick<Scene, 'title' | 'summary' | 'read_aloud' | 'content'> }
  | { kind: 'session'; record: Pick<Session, 'title' | 'summary'> };

/** Plain text from a field's markdown, cut at a sentence end near `max` characters. */
export function plainText(md: string | null | undefined, max: number): string {
  const text = mdToPlain(md).replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
}

/** Ids of the PCs, NPCs and places a field links to with @-mentions. */
export function mentionedSubjects(...fields: (string | null | undefined)[]): string[] {
  const ids: string[] = [];
  for (const md of fields) {
    if (!md) continue;
    for (const m of md.matchAll(refRegex())) {
      const kind = (m[2] ?? m[4] ?? '').toLowerCase();
      const id = m[3] ?? m[5];
      if ((kind === 'pc' || kind === 'npc' || kind === 'location') && id && !ids.includes(id)) ids.push(id);
    }
  }
  return ids;
}

const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();

/** The picture a record would get: what it shows, in what style and shape. */
export function pictureBrief(target: PictureTarget): PictureBrief {
  switch (target.kind) {
    case 'npc': {
      const n = target.record;
      return {
        kind: 'npc', style: 'realistic', shape: 'portrait', framing: 'close', selfId: n.id,
        prompt: join(`Portrait of ${n.name || 'a stranger'}${n.role ? `, ${n.role}` : ''}.`, plainText(n.description, 400)),
        subjectIds: mentionedSubjects(n.description).filter(id => id !== n.id),
      };
    }
    case 'pc': {
      const p = target.record;
      const who = [p.race, p.class].filter(Boolean).join(' ');
      return {
        kind: 'pc', style: 'realistic', shape: 'portrait', framing: 'close', selfId: p.id,
        prompt: join(`Portrait of ${p.character_name || 'an adventurer'}${who ? `, ${who}` : ''}.`, plainText(p.background, 300)),
        subjectIds: [],
      };
    }
    case 'location': {
      const l = target.record;
      const what = l.location_type ? `, a ${l.location_type.replace(/_/g, ' ')}` : '';
      return {
        kind: 'location', style: 'map', shape: 'wide', selfId: l.id,
        prompt: join(`Map of ${l.name || 'an unnamed place'}${what}${l.region ? ` in ${l.region}` : ''}.`, plainText(l.description, 400)),
        subjectIds: [],
      };
    }
    case 'item': {
      const i = target.record;
      const what = [i.rarity?.replace(/_/g, ' '), i.item_type?.replace(/_/g, ' ')].filter(Boolean).join(' ');
      return {
        kind: 'item', style: 'realistic', shape: 'square',
        prompt: join(`${i.name || 'A curious object'}${what ? `, a ${what}` : ''}, shown on its own against a plain dark background.`, plainText(i.description, 300)),
        subjectIds: [],
      };
    }
    case 'scene': {
      const s = target.record;
      return {
        kind: 'scene', style: 'realistic', shape: 'wide',
        prompt: join(s.title ? `${s.title}.` : '', plainText(s.read_aloud || s.summary || s.content, 450)),
        subjectIds: mentionedSubjects(s.read_aloud, s.summary, s.content),
      };
    }
    case 'session': {
      // A moment from the session: the DM cuts the recap down to the one they want.
      const s = target.record;
      return {
        kind: 'session', style: 'realistic', shape: 'wide',
        prompt: join(s.title ? `${s.title}.` : '', plainText(s.summary, 450)),
        subjectIds: mentionedSubjects(s.summary),
      };
    }
  }
}

/** A place's type in words for the model: "faction_hq" → "faction hq". */
export const placeNote = (type: string | null | undefined) => type?.replace(/_/g, ' ').trim() || undefined;

/** PCs, NPCs and places as what a picture can show. */
export function pictureSubjects(
  pcs: Pick<PlayerCharacter, 'id' | 'character_name' | 'race' | 'class' | 'portrait_path'>[],
  npcs: Pick<NPC, 'id' | 'name' | 'role' | 'portrait_path'>[],
  locations: Pick<Location, 'id' | 'name' | 'location_type' | 'map_path'>[] = [],
): PictureSubject[] {
  return [
    ...pcs.map(p => ({ id: p.id, kind: 'pc' as const, name: p.character_name, note: [p.race, p.class].filter(Boolean).join(' ') || undefined, image: p.portrait_path })),
    ...npcs.map(n => ({ id: n.id, kind: 'npc' as const, name: n.name, note: n.role || undefined, image: n.portrait_path })),
    ...locations.map(l => ({ id: l.id, kind: 'location' as const, name: l.name, note: placeNote(l.location_type), image: l.map_path ?? null })),
  ];
}

/**
 * Whether a picture of this kind takes a place's picture as a reference. A
 * portrait doesn't (the place would take over the person), nor an item.
 */
export const takesPlaces = (kind: PictureKind) => kind === 'scene' || kind === 'session' || kind === 'location';

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where someone or somewhere is first named in the text (whole words), or -1.
 * A person may also be named by a first name that no one else shares; a place
 * only by its whole name ("the harbor" isn't "Harbor District").
 */
function nameIndex(text: string, person: PictureSubject, everyone: PictureSubject[]): number {
  const find = (name: string) => {
    const m = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])`, 'iu').exec(text);
    return m ? m.index : -1;
  };
  const full = person.name.trim();
  if (full.length < 3) return -1;
  const at = find(full);
  if (at >= 0 || person.kind === 'location') return at;
  const first = full.split(/\s+/)[0];
  if (first === full || first.length < 4) return -1;
  const shared = everyone.some(o => o.id !== person.id && o.name.trim().split(/\s+/)[0].toLowerCase() === first.toLowerCase());
  return shared ? -1 : find(first);
}

/**
 * The pictures to send as references, without being asked: the record's own
 * first, then those it was told about, then anyone or anywhere with a picture
 * named in the description, in the order they're named. Those without a
 * picture are left out, and at most four go.
 *
 * One place at most, so the people keep their slots: the record's own when
 * it's a place, otherwise the first one found. It goes last (or first when
 * it's the record's own), and people fill the other three slots. `places`
 * false (a portrait or an item) sends no place at all.
 */
export function findReferences(prompt: string, ids: string[], subjects: PictureSubject[], selfId?: string, places = true): PictureSubject[] {
  const withImage = subjects.filter(s => s.image && (places || s.kind !== 'location'));
  const byId = new Map(withImage.map(s => [s.id, s]));
  const people = subjects.filter(s => s.kind !== 'location');
  const found: PictureSubject[] = [];
  const add = (s: PictureSubject | undefined) => {
    if (s && !found.includes(s)) found.push(s);
  };
  if (selfId) add(byId.get(selfId));
  ids.forEach(id => add(byId.get(id)));
  withImage
    .map(s => ({ s, at: nameIndex(prompt, s, people) }))
    .filter(h => h.at >= 0)
    .sort((a, b) => a.at - b.at)
    .forEach(h => add(h.s));
  const place = found.find(s => s.kind === 'location');
  const who = found.filter(s => s.kind !== 'location').slice(0, MAX_REFERENCES - (place ? 1 : 0));
  if (!place) return who;
  return place.id === selfId ? [place, ...who] : [...who, place];
}

/** Said after the people's references: keep their look, not their pictures' art style. */
const KEEP_PEOPLE = 'Keep each of them looking as they do in their reference image: the same face, hair, build and clothing. Show them in the style described below, not the art style of their reference image.';

/**
 * Said after a place's reference. A place's picture is often a map seen from
 * above, so the model is told to take what the place looks like from it, not
 * the map itself.
 */
const KEEP_PLACE = 'This is where the picture is set: take the look of the place from it, its buildings or landscape, materials and landmarks. It may be a map seen from above or a painting, so do not copy its viewpoint or art style.';

/**
 * Tells the model who or what each reference picture shows, in order. A
 * reference passes on its own art style too (a cartoon portrait made a
 * Realistic picture half cartoon), so each says to take only the look from it.
 */
export function labelReferences(refs: PictureSubject[]): string {
  if (refs.length === 0) return '';
  const lastPerson = refs.reduce((at, s, i) => (s.kind === 'location' ? at : i), -1);
  return refs.flatMap((s, i) => [
    `Reference image ${i + 1} shows ${s.name}${s.note ? ` (${s.note})` : ''}.`,
    ...(s.kind === 'location' ? [KEEP_PLACE] : i === lastPerson ? [KEEP_PEOPLE] : []),
  ]).join(' ');
}

/**
 * The prompt names the people in it ("Portrait of Sable Thorne…") so their
 * references line up, and the model will sometimes write those names into the
 * picture as a caption or a sign. This says not to.
 */
export const NO_WRITING = 'No text anywhere in the picture: no names, captions, titles, labels, signs or lettering.';

/**
 * Left to itself the model fills a portrait's background with passers-by and
 * a scene with extra figures. This keeps a picture to the people its
 * description asks for; a scene that asks for a crowd still gets one.
 */
export const NO_EXTRA_PEOPLE = 'Only the people the description asks for appear in the picture: no other people, bystanders, crowds or figures in the background unless the description asks for them.';

/**
 * The full description sent to the model: who the references are, the
 * picture, how it's framed, the style, then no extra people and no writing.
 */
export function composePrompt(prompt: string, style: PictureStyleId, refs: PictureSubject[], framingId?: PictureFraming): string {
  const labels = labelReferences(refs);
  const framing = PICTURE_FRAMINGS.find(f => f.id === framingId)?.words ?? '';
  const words = PICTURE_STYLES.find(s => s.id === style)?.words ?? '';
  const room = MAX_PICTURE_PROMPT - labels.length - framing.length - words.length - NO_EXTRA_PEOPLE.length - NO_WRITING.length - 20;
  const body = prompt.replace(/\s+/g, ' ').trim().slice(0, Math.max(0, room));
  return [labels, body, framing, words, NO_EXTRA_PEOPLE, NO_WRITING].filter(Boolean).join('\n\n');
}

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function fromBase64(data: string, type: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * Fetches and shrinks each reference picture to send along. Returns only the
 * subjects whose picture came through, so the labels match the pictures.
 */
export async function loadReferences(subjects: PictureSubject[]): Promise<{ subjects: PictureSubject[]; references: ImageReference[] }> {
  const paths = subjects.flatMap(p => (p.image ? [p.image] : []));
  if (paths.length === 0) return { subjects: [], references: [] };
  const urls = await EntityImages.signedUrls(paths, 600);
  const loaded = await Promise.all(subjects.map(async p => {
    const url = p.image ? urls.get(p.image) : undefined;
    if (!url) return null;
    try {
      const res = await fetch(url);
      if (!res.ok) return null;
      const small = await shrinkImage(await res.blob(), REFERENCE_SIDE, true);
      if (!REFERENCE_TYPES.includes(small.type)) return null; // a GIF the browser couldn't redraw
      return { person: p, reference: { data: await toBase64(small), type: small.type } };
    } catch {
      return null;
    }
  }));
  const ok = loaded.filter((x): x is NonNullable<typeof x> => x !== null);
  return { subjects: ok.map(x => x.person), references: ok.map(x => x.reference) };
}

export interface PictureRequest {
  prompt: string;
  style: PictureStyleId;
  shape: PictureShape;
  /** How close a portrait is framed, when it's a PC or NPC portrait. */
  framing?: PictureFraming;
  /** Those whose pictures go along as references (at most four). */
  subjects: PictureSubject[];
}

/**
 * Cloudflare checks every picture it makes and holds back some photoreal ones
 * that a painting of the same description gets past: in testing, a blacksmith
 * who lost an eye in a bottle fight. Said when the backup model holds it back too.
 */
export const REALISTIC_REFUSED = 'The image model held back the realistic version. Wounds and gore look too real in that style, so try Painted, or leave them out of the description.';

/** Said beside a picture the backup model made. */
export const BACKUP_NOTE = 'Cloudflare held this one back, so the backup model made it. That model can’t use reference portraits, so people may not look quite like themselves.';

export interface PictureResult {
  blob: Blob;
  /** Whose pictures went along as references. */
  used: PictureSubject[];
  /** True when the main model's picture was held back and the backup model made this one. */
  backup: boolean;
}

type Reply = { ok: true; blob: Blob } | { ok: false; status: number; code?: string; error?: string };

async function askForPicture(body: { prompt: string; references: ImageReference[]; shape: PictureShape; model?: 'backup' }, signal?: AbortSignal): Promise<Reply> {
  const res = await fetch('/api/generate-image', { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body), signal });
  const got = await res.json().catch(() => ({})) as { image?: string; type?: string; error?: string; code?: string };
  return res.ok && got.image
    ? { ok: true, blob: fromBase64(got.image, got.type ?? 'image/png') }
    : { ok: false, status: res.status, code: got.code, error: got.error };
}

/**
 * Makes a picture. When Cloudflare holds back the main model's picture, asks
 * the backup model for one from the same description, without the reference
 * portraits (it can't take them). Throws with a message for the DM when
 * neither can.
 */
export async function generatePicture(req: PictureRequest, signal?: AbortSignal): Promise<PictureResult> {
  const { subjects, references } = await loadReferences(req.subjects.slice(0, MAX_REFERENCES));
  let reply = await askForPicture({ prompt: composePrompt(req.prompt, req.style, subjects, req.framing), references, shape: req.shape }, signal);
  if (reply.ok) return { blob: reply.blob, used: subjects, backup: false };

  if (reply.code === 'refused') {
    reply = await askForPicture({ prompt: composePrompt(req.prompt, req.style, [], req.framing), references: [], shape: req.shape, model: 'backup' }, signal);
    if (reply.ok) return { blob: reply.blob, used: [], backup: true };
  }
  if (reply.code === 'quota') throw new Error(quotaMessage());
  if (reply.code === 'refused' && req.style === 'realistic') throw new Error(REALISTIC_REFUSED);
  throw new Error(reply.error || `The picture couldn’t be made (error ${reply.status}). Try again in a moment.`);
}

/** Keeps a generated picture in the image bucket, returning its path. */
export async function savePicture(blob: Blob): Promise<string> {
  return EntityImages.upload(await shrinkImage(blob));
}
