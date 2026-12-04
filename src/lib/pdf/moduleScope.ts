// Which of the campaign's records an adventure-module book covers: the chosen
// modules, their parts and scenes, and everything they mention or link to
// (NPCs, places, encounters, creatures). Also the text the assistant reads to
// write the book's connecting prose, and the ids it may use.

import type { CampaignExport } from '../campaignMarkdown';
import { parseCombatants, threadState } from '../campaignMarkdown';
import type { Hook, Module, Scene, Submodule } from '../database.types';
import { parseLinkedIds } from '../moduleStructure';
import { refRegex } from '../slashMarkdown';
import { EMPTY_PLAN, MAX_DIGEST_CHARS, type KnownIds, type ModuleBookPlan } from '../moduleBookPlan';

const byOrder = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;

/** Modules in chapter order, then by title. */
export function modulesInChapterOrder(modules: Module[]): Module[] {
  return [...modules].sort((a, b) =>
    (a.chapter ?? '').localeCompare(b.chapter ?? '', undefined, { numeric: true })
    || (a.title ?? '').localeCompare(b.title ?? '', undefined, { sensitivity: 'base', numeric: true }));
}

export interface ModuleScope {
  modules: Module[];
  parts: Map<string, Submodule[]>;
  scenes: Map<string, Scene[]>;
  /** Threads tied to the chosen modules, that aren't resolved. */
  threads: Hook[];
}

/** The chosen modules (in chapter order) and their parts and scenes. */
export function moduleScope(data: CampaignExport, moduleIds: string[]): ModuleScope {
  const chosen = new Set(moduleIds);
  const modules = modulesInChapterOrder(data.tables.modules.filter(m => chosen.has(m.id)));
  const parts = new Map(modules.map(m => [m.id, data.tables.submodules.filter(s => s.module_id === m.id).sort(byOrder)]));
  const scenes = new Map([...parts.values()].flat().map(p => [p.id, data.tables.scenes.filter(s => s.submodule_id === p.id).sort(byOrder)]));
  const threads = data.tables.hooks.filter(h => h.module_id && chosen.has(h.module_id) && threadState(h) !== 'resolved');
  return { modules, parts, scenes, threads };
}

/** Every scene of a module, part by part. */
export const scenesOfModule = (scope: ModuleScope, moduleId: string) =>
  (scope.parts.get(moduleId) ?? []).flatMap(p => scope.scenes.get(p.id) ?? []);

/** Every Markdown field of the chosen modules, parts, scenes and sheets. */
function scopeText(data: CampaignExport, scope: ModuleScope): string[] {
  const ids = new Set(scope.modules.map(m => m.id));
  return [
    ...scope.modules.flatMap(m => [m.synopsis, m.encounters, m.rewards, m.dm_notes]),
    ...[...scope.parts.values()].flat().flatMap(p => [p.summary, p.content, p.dm_notes]),
    ...[...scope.scenes.values()].flat().flatMap(s => [s.summary, s.read_aloud, s.content, s.dm_notes]),
    ...data.tables.module_sheets.filter(s => ids.has(s.module_id)).flatMap(s => [s.content, s.dm_notes]),
  ].filter((t): t is string => !!t);
}

/** The ids mentioned (@-references) in some text, by kind. */
export function mentions(texts: string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const t of texts) {
    for (const m of t.matchAll(refRegex())) {
      // New mentions fill groups 1–3 (label, kind, id); legacy ones 4–6 (kind, id, name).
      const kind = (m[2] ?? m[4])?.replace('creature', 'statblock');
      const id = m[3] ?? m[5];
      if (!kind || !id) continue;
      if (!out.has(kind)) out.set(kind, new Set());
      out.get(kind)!.add(id);
    }
  }
  return out;
}

/** What the book's appendices hold: everything the chapters use, in the order first met. */
export interface Appendix { npcs: string[]; places: string[]; encounters: string[]; statblocks: string[] }

export function appendixOf(data: CampaignExport, scope: ModuleScope, plan: ModuleBookPlan): Appendix {
  const said = mentions(scopeText(data, scope));
  const npcIds = new Set([...data.tables.npcs, ...data.canon.npcs].map(n => n.id));
  const placeIds = new Set([...data.tables.locations, ...data.canon.locations].map(l => l.id));
  const encounterIds = new Set(data.tables.encounters.map(e => e.id));
  const statIds = new Set(data.tables.monster_statblocks.map(s => s.id));
  const scenePlans = plan.chapters.flatMap(c => c.scenes);

  const npcs = [...new Set([...scenePlans.flatMap(s => s.npc_ids), ...(said.get('npc') ?? [])])].filter(id => npcIds.has(id));
  const places = [...new Set([...scenePlans.flatMap(s => (s.location_id ? [s.location_id] : [])), ...(said.get('location') ?? [])])].filter(id => placeIds.has(id));
  const encounters = [...new Set([
    ...[...scope.parts.values()].flat().flatMap(p => parseLinkedIds(p.linked_encounter_ids)),
    ...scenePlans.flatMap(s => s.encounter_ids),
  ])].filter(id => encounterIds.has(id));

  const allNpcs = [...data.tables.npcs, ...data.canon.npcs];
  const statblocks = [...new Set([
    ...encounters.flatMap(id => parseCombatants(data.tables.encounters.find(e => e.id === id)?.combatants).flatMap(c => (c.statblock_id ? [c.statblock_id] : []))),
    ...[...scope.parts.values()].flat().flatMap(p => parseLinkedIds(p.linked_monster_ids)),
    ...[...scope.scenes.values()].flat().flatMap(s => parseLinkedIds(s.linked_monster_ids)),
    ...(said.get('statblock') ?? []),
    ...npcs.flatMap(id => allNpcs.find(n => n.id === id)?.statblock_id ?? []),
  ])].filter(id => statIds.has(id));

  return { npcs, places, encounters, statblocks };
}

/** The ids the assistant may use in its plan. */
export function knownIds(data: CampaignExport, scope: ModuleScope): KnownIds {
  return {
    modules: new Set(scope.modules.map(m => m.id)),
    sceneModule: new Map(scope.modules.flatMap(m => scenesOfModule(scope, m.id).map(s => [s.id, m.id] as const))),
    npcs: new Set([...data.tables.npcs, ...data.canon.npcs].map(n => n.id)),
    places: new Set([...data.tables.locations, ...data.canon.locations].map(l => l.id)),
    encounters: new Set(data.tables.encounters.map(e => e.id)),
  };
}

// --------------- what the assistant reads ---------------

const KIND_TAG: Record<string, string> = { location: 'place', hook: 'thread', creature: 'statblock' };

/** A field as one line for the assistant: mentions kept as "Name [npc:id]", cut to `max` characters. */
function cut(md: string | null | undefined, max: number): string {
  if (!md || max <= 0) return '';
  const t = md
    .replace(refRegex(), (_m, label, kind, id, lkind, lid, lname) =>
      `${label ?? lname ?? ''} [${KIND_TAG[kind ?? lkind] ?? kind ?? lkind}:${id ?? lid}]`)
    .replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max).trimEnd()}…` : t;
}

const line = (label: string, md: string | null | undefined, max: number) => {
  const t = cut(md, max);
  return t ? `${label}: ${t}` : '';
};

function digestAt(data: CampaignExport, scope: ModuleScope, k: number): string {
  const n = (x: number) => Math.round(x * k);
  const t = data.tables;
  const c = data.campaign;
  const names = (ids: (string | null | undefined)[], rows: { id: string; name?: string; title?: string }[]) =>
    ids.flatMap(id => { const r = rows.find(x => x.id === id); return r ? [r.name ?? r.title ?? ''] : []; }).join(', ');
  const npcs = [...t.npcs, ...data.canon.npcs];
  const places = [...t.locations, ...data.canon.locations];
  const out: string[] = [];
  const push = (...lines: string[]) => out.push(...lines.filter(Boolean));

  push('== CAMPAIGN ==', `Title: ${c.title?.trim() || c.name}`, data.world ? `World: ${data.world.name}${data.world.era ? ` (${data.world.era})` : ''}` : '',
    line('Pitch', c.description, n(1500)), line('Story so far', c.plot_summary, n(4000)), line('World notes', c.world_info, n(1500)), '');

  const party = t.player_characters.filter(p => p.is_active);
  if (party.length) {
    push('== THE PARTY ==');
    for (const p of party) {
      push(`- ${p.character_name}: ${[p.race, p.class, p.level ? `level ${p.level}` : ''].filter(Boolean).join(' ')}. ${cut(p.story_hooks, n(500))}`);
    }
    push('');
  }

  push('== MODULES: one chapter each, in this order ==');
  for (const m of scope.modules) {
    push(`[module:${m.id}] ${m.chapter ? `${m.chapter} · ` : ''}${m.title} (${m.status})`,
      line('Synopsis', m.synopsis, n(2000)), line('Encounter notes', m.encounters, n(800)), line('Rewards', m.rewards, n(500)),
      line('DM notes', m.dm_notes, n(800)));
    for (const sh of t.module_sheets.filter(s => s.module_id === m.id)) push(line(`Sheet "${sh.title}"`, sh.content, n(800)));
    for (const p of scope.parts.get(m.id) ?? []) {
      push(`  Part: ${p.title}${p.submodule_type ? ` (${p.submodule_type})` : ''}`, line('  Summary', p.summary, n(500)), line('  Text', p.content, n(1200)),
        line('  Encounters', names(parseLinkedIds(p.linked_encounter_ids), t.encounters.map(e => ({ ...e, name: `${e.name} [encounter:${e.id}]` }))), 500));
      for (const s of scope.scenes.get(p.id) ?? []) {
        push(`    [scene:${s.id}] ${s.title}${s.scene_type ? ` (${s.scene_type})` : ''}`, line('    Summary', s.summary, n(500)),
          line('    Read aloud', s.read_aloud, n(400)), line('    Text', s.content, n(1600)), line('    DM notes', s.dm_notes, n(500)),
          line('    Creatures', names(parseLinkedIds(s.linked_monster_ids), t.monster_statblocks), 300));
      }
    }
    push('');
  }

  const threads = t.hooks.filter(h => threadState(h) === 'active' || threadState(h) === 'seed' || scope.threads.includes(h));
  if (threads.length) {
    push('== THREADS (the campaign’s open story threads) ==');
    for (const h of threads) {
      push(`[thread:${h.id}] ${h.title} (${threadState(h)}${h.module_id ? `, tied to ${t.modules.find(m => m.id === h.module_id)?.title ?? 'a module'}` : ''}). ${cut(h.description, n(500))}`);
    }
    push('');
  }

  push('== NPCS ==');
  for (const p of npcs) {
    push(`[npc:${p.id}] ${p.name}: ${[p.role, p.status !== 'active' ? p.status : '', p.location_id ? `at ${places.find(l => l.id === p.location_id)?.name ?? ''}` : p.location ?? '',
      names(p.faction_ids ?? [], t.factions)].filter(Boolean).join('; ')}. ${cut(p.description, n(300))} ${cut(p.hooks_motivations, n(300))}`.trim());
  }
  push('', '== PLACES ==');
  for (const l of places) {
    push(`[place:${l.id}] ${l.name}: ${[l.location_type, l.region, l.parent_id ? `within ${places.find(x => x.id === l.parent_id)?.name ?? ''}` : ''].filter(Boolean).join(', ')}. ${cut(l.description, n(300))}`.trim());
  }
  if (t.factions.length) {
    push('', '== FACTIONS ==');
    for (const f of t.factions) push(`${f.name}: ${cut(f.agenda || f.overview, n(300))}`);
  }
  if (t.encounters.length) {
    push('', '== ENCOUNTERS ==');
    for (const e of t.encounters) {
      const who = parseCombatants(e.combatants).map(x => `${x.count > 1 ? `${x.count} ` : ''}${x.name}`).join(', ');
      push(`[encounter:${e.id}] ${e.name}${e.difficulty ? ` (${e.difficulty})` : ''}: ${who}. ${cut(e.description, n(200))}`.trim());
    }
  }
  const lore = [...t.lore_entries, ...data.canon.lore_entries];
  if (lore.length && k >= 0.5) {
    push('', '== LORE ==');
    for (const e of lore) push(`${e.title}: ${cut(e.content, n(250))}`);
  }
  return out.join('\n');
}

/** The campaign as the assistant reads it, shortened until it fits. */
export function buildDigest(data: CampaignExport, scope: ModuleScope): string {
  for (const k of [1, 0.6, 0.35, 0.2]) {
    const text = digestAt(data, scope, k);
    if (text.length <= MAX_DIGEST_CHARS) return text;
  }
  return digestAt(data, scope, 0.1).slice(0, MAX_DIGEST_CHARS);
}

export { EMPTY_PLAN };
