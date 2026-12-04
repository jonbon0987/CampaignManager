// api/module-book.ts
// -----------------------------------------------------------
// Writes the connecting text of an adventure-module PDF: the adventure's
// background, overview and hooks, advice for running it, each chapter's
// opening and close, and how the party gets from scene to scene. It also says
// which NPCs, places and encounters belong in each scene, by id. It never
// rewrites the DM's own text: the PDF prints that word for word.
//
//   POST { digest, provider? }
//
// digest: the campaign as the app writes it for this (src/lib/pdf/moduleScope
// buildDigest): the chosen modules with their parts and scenes, then the
// party, threads, NPCs, places and encounters to draw on, each with its id.
// Returns { plan }, the raw plan; the app checks every id before using it.
// -----------------------------------------------------------

import './_env.js';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from './_auth.js';
import { resolveProvider, structuredExtract, friendlyError } from './_ai.js';
import { MAX_DIGEST_CHARS, MODULE_BOOK_SCHEMA } from '../src/lib/moduleBookPlan.js';

const MAX_OUTPUT_TOKENS = 16_384;
// Stop retrying a busy AI in time to answer (maxDuration is 300 s).
const TIME_BUDGET_MS = 260_000;

const SYSTEM = `You are the editor of a tabletop RPG adventure module. A Dungeon Master has written the adventure in pieces: modules (one per chapter), each split into parts and scenes, plus the campaign's NPCs, places, threads and encounters. You write the connecting text that turns those pieces into a module another DM could pick up and run, the way a published adventure reads.

== WHAT YOU WRITE ==

- Title and tagline for the cover.
- Adventure background: what is going on and why, who wants what, and the secrets behind it. For the DM.
- Adventure overview: how the adventure unfolds, a short paragraph per chapter.
- Adventure hooks: two to four ways to draw the party in, built on the campaign's open threads and the characters' own story hooks. Name the characters when a hook is theirs.
- Running the adventure: pacing, tone, the NPCs worth playing well, what to do if the party goes off track.
- For each chapter (one per module, in the order given): an opening (what the chapter is about and how it begins), then for each of its scenes, in order, a lead-in of one to three sentences on how the party comes to it from the scene before, the NPCs who appear in it, where it happens, and the encounters that happen in it. Then how the chapter can end and where that leads.
- A conclusion: the ways the adventure can end, rewards, and what's left for later.

== RULES ==

- Build only on what the campaign text says. Don't invent new NPCs, places, factions, items or events; you may infer how scenes connect when the text implies it.
- The DM's own scene text, read-aloud and notes are printed as written right after your lead-in, so don't repeat or summarise them. Your lead-ins bridge; they don't retell.
- Use ids exactly as given ([module:…], [scene:…], [npc:…], [place:…], [encounter:…]); give the bare id, without the brackets or the kind. Put an NPC, place or encounter in a scene only when the text puts it there or clearly implies it; leave the list empty otherwise.
- Write for the DM: second person is fine ("If the party…"), present tense, plain and vivid. Use Markdown: short paragraphs, **bold** for names of chapters, lists where they help. No headings inside your text.
- Keep it tight. A lead-in is one to three sentences; a chapter opening one or two paragraphs.

Return everything through the tool, with every module as a chapter and every scene of it listed.`;

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const userId = await requireAuth(req, res);
  if (!userId) return;

  const startedAt = Date.now();
  const body = (req.body ?? {}) as { digest?: unknown; provider?: string };
  if (typeof body.digest !== 'string' || !body.digest.trim()) return res.status(400).json({ error: 'Expected { digest }' });
  if (body.digest.length > MAX_DIGEST_CHARS + 1000) return res.status(413).json({ error: 'That campaign is too long to send in one go. Choose fewer modules.' });

  try {
    const plan = await structuredExtract({
      provider: resolveProvider(body.provider),
      system: SYSTEM,
      userContent: `The campaign:\n\n${body.digest}`,
      schema: MODULE_BOOK_SCHEMA as unknown as Record<string, unknown>,
      schemaDescription: 'The adventure module’s connecting text, and which NPCs, places and encounters belong in each scene.',
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      retryUntil: startedAt + TIME_BUDGET_MS,
    });
    return res.status(200).json({ plan });
  } catch (err) {
    console.error('module-book', err);
    return res.status(500).json({ error: friendlyError(err) });
  }
}
