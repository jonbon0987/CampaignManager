// The adventure-module PDF's plan: the connecting text the assistant writes
// (background, overview, hooks, chapter openings, how the party gets from
// scene to scene) and which of the campaign's records belong where, by id.
// The records themselves are drawn by the PDF templates, word for word.
//
// Shared by /api/module-book and the app, so it imports nothing.

export interface ScenePlan {
  scene_id: string;
  /** One to three sentences: how the party comes to this scene. */
  lead_in: string;
  npc_ids: string[];
  location_id: string | null;
  encounter_ids: string[];
}

export interface ChapterPlan {
  module_id: string;
  /** What the chapter is about and how it opens (Markdown). */
  intro: string;
  scenes: ScenePlan[];
  /** How the chapter can end, and where it leads (Markdown). */
  outro: string;
}

export interface ModuleBookPlan {
  title: string;
  tagline: string;
  background: string;
  overview: string;
  hooks: { title: string; text: string }[];
  running: string;
  chapters: ChapterPlan[];
  conclusion: string;
}

/** A plan with no connecting text: the book is drawn from the records alone. */
export const EMPTY_PLAN: ModuleBookPlan = {
  title: '', tagline: '', background: '', overview: '', hooks: [], running: '', chapters: [], conclusion: '',
};

/** The most campaign text sent to the assistant. */
export const MAX_DIGEST_CHARS = 160_000;

const str = { type: 'string' } as const;
const ids = (what: string) => ({ type: 'array', items: str, description: what });

export const MODULE_BOOK_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string', description: 'The adventure’s title: evocative, a few words. Keep the campaign’s or module’s own title if it has a good one.' },
    tagline: { type: 'string', description: 'One sentence that sells the adventure, for the cover.' },
    background: { type: 'string', description: 'Adventure background, for the DM: what is going on and why, who wants what, the secrets behind it. Two to four short paragraphs of Markdown.' },
    overview: { type: 'string', description: 'Adventure overview: how it unfolds, chapter by chapter, a short paragraph each. Markdown; name each chapter in bold.' },
    hooks: {
      type: 'array',
      description: 'Two to four ways to draw the party in, built on the campaign’s threads and the characters’ own story hooks.',
      items: {
        type: 'object',
        properties: { title: { type: 'string', description: 'A few words.' }, text: { type: 'string', description: 'Two to four sentences.' } },
        required: ['title', 'text'],
      },
    },
    running: { type: 'string', description: 'Running the adventure: pacing, tone, the NPCs to play well, what to do if the party goes off track. Markdown, a few short paragraphs or a list.' },
    chapters: {
      type: 'array',
      description: 'One chapter per module, in the order given.',
      items: {
        type: 'object',
        properties: {
          module_id: { type: 'string', description: 'The module’s id, exactly as given in [module:…].' },
          intro: { type: 'string', description: 'What this chapter is about and how it begins: one or two paragraphs of Markdown, for the DM.' },
          scenes: {
            type: 'array',
            description: 'Every scene of this module, in the order given.',
            items: {
              type: 'object',
              properties: {
                scene_id: { type: 'string', description: 'The scene’s id, exactly as given in [scene:…].' },
                lead_in: { type: 'string', description: 'One to three sentences, for the DM: how the party comes to this scene from the one before. Empty for the chapter’s first scene.' },
                npc_ids: ids('The NPCs who appear in this scene, by their [npc:…] ids. Only ones the campaign text puts there.'),
                location_id: { type: ['string', 'null'], description: 'Where the scene happens, by its [place:…] id, or null.' },
                encounter_ids: ids('Encounters that happen in this scene, by their [encounter:…] ids.'),
              },
              required: ['scene_id', 'lead_in', 'npc_ids', 'location_id', 'encounter_ids'],
            },
          },
          outro: { type: 'string', description: 'Concluding the chapter: how it can end, and where that leads. One short paragraph of Markdown.' },
        },
        required: ['module_id', 'intro', 'scenes', 'outro'],
      },
    },
    conclusion: { type: 'string', description: 'Concluding the adventure: the ways it can end, rewards, and threads left for later. One or two short paragraphs of Markdown.' },
  },
  required: ['title', 'tagline', 'background', 'overview', 'hooks', 'running', 'chapters', 'conclusion'],
} as const;

/** The ids the plan may use, by kind. */
export interface KnownIds {
  modules: Set<string>;
  /** Each scene id → its module id. */
  sceneModule: Map<string, string>;
  npcs: Set<string>;
  places: Set<string>;
  encounters: Set<string>;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const list = (v: unknown) => (Array.isArray(v) ? v : []);
/** Ids as given ("npc:abc" or "[npc:abc]" are read as "abc"), only known ones, once each. */
const idsIn = (v: unknown, known: Set<string>) =>
  [...new Set(list(v).map(x => text(x).replace(/^\[?\w+:/, '').replace(/\]$/, '')).filter(id => known.has(id)))];
const oneId = (v: unknown, known: Set<string>) => idsIn([v], known)[0] ?? null;

/**
 * The assistant's answer, made safe to draw: strings where strings belong,
 * only ids that exist, each module and scene once, scenes under their own module.
 */
export function cleanPlan(raw: unknown, known: KnownIds): ModuleBookPlan {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seenModules = new Set<string>();
  const chapters: ChapterPlan[] = [];
  for (const c of list(r.chapters)) {
    const ch = (c ?? {}) as Record<string, unknown>;
    const moduleId = oneId(ch.module_id, known.modules);
    if (!moduleId || seenModules.has(moduleId)) continue;
    seenModules.add(moduleId);
    const seenScenes = new Set<string>();
    const scenes: ScenePlan[] = [];
    for (const s of list(ch.scenes)) {
      const sc = (s ?? {}) as Record<string, unknown>;
      const sceneId = text(sc.scene_id).replace(/^\[?\w+:/, '').replace(/\]$/, '');
      if (known.sceneModule.get(sceneId) !== moduleId || seenScenes.has(sceneId)) continue;
      seenScenes.add(sceneId);
      scenes.push({
        scene_id: sceneId,
        lead_in: text(sc.lead_in),
        npc_ids: idsIn(sc.npc_ids, known.npcs),
        location_id: oneId(sc.location_id, known.places),
        encounter_ids: idsIn(sc.encounter_ids, known.encounters),
      });
    }
    chapters.push({ module_id: moduleId, intro: text(ch.intro), scenes, outro: text(ch.outro) });
  }
  return {
    title: text(r.title),
    tagline: text(r.tagline),
    background: text(r.background),
    overview: text(r.overview),
    hooks: list(r.hooks).map(h => ({ title: text((h as Record<string, unknown>)?.title), text: text((h as Record<string, unknown>)?.text) })).filter(h => h.text),
    running: text(r.running),
    chapters,
    conclusion: text(r.conclusion),
  };
}
