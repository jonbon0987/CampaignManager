// What the ⌘K palette lists in each scope: records to open and actions to run.

import { useMemo } from 'react';
import type { Tab } from '../../App';
import type { WorldTab } from '../../types/world';
import { useCampaign } from '../../context/CampaignContext';
import { useWorld } from '../../context/WorldContext';
import { useItems } from '../../context/items';
import { blankItem, itemLine } from '../../lib/items';
import { markDraft } from '../../hooks/useDiscardBlankDraft';
import { usePlanNextSession } from '../../hooks/useSessionLifecycle';
import { blankSession, lastPlayed, nextSessionNumber, sessionName, STATUS_LABEL } from '../../lib/sessionLifecycle';
import { kindMeta } from '../../lib/randomEncounter';
import type { WorldCombatSubView } from '../world/WorldViews';
import type { PaletteItem } from './CommandPalette';

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ');

const CAMPAIGN_PLACES: { tab: Tab; label: string; glyph: string; view?: string }[] = [
  { tab: 'overview', label: 'Home', glyph: '❖' },
  { tab: 'sessions', label: 'Sessions', glyph: '❧' },
  { tab: 'modules', label: 'Modules', glyph: '◇' },
  { tab: 'threads', label: 'Threads', glyph: '✧' },
  { tab: 'threads', label: 'Inbox (ideas)', glyph: '✎' },
  { tab: 'combat', label: 'Encounters', glyph: '⚔' },
  { tab: 'combat', label: 'Random tables', glyph: '⚄', view: 'random' },
  { tab: 'combat', label: 'Stat sheets', glyph: '◆', view: 'statblocks' },
  { tab: 'cast', label: 'Cast', glyph: '❦' },
  { tab: 'cast', label: 'Relationship web', glyph: '❦', view: 'web' },
  { tab: 'locations', label: 'Locations', glyph: '✦' },
  { tab: 'lore', label: 'Lore', glyph: '❡' },
  { tab: 'items', label: 'Items', glyph: '✠' },
  { tab: 'settings', label: 'Campaign settings', glyph: '⚙' },
];

export interface CampaignPaletteHandlers {
  openRecord: (tab: Tab, id: string, kind?: string) => void;
  openView: (tab: Tab, view?: string) => void;
  runMode: boolean;
  toggleRun: () => void;
  openSessionTools: () => void;
  openNote: () => void;
  openShortcuts: () => void;
  openExport: () => void;
  backToWorld: () => void;
}

export function useCampaignPaletteItems(h: CampaignPaletteHandlers): PaletteItem[] {
  const c = useCampaign();
  const {
    sessions, pcs, npcs, locations, factions, hooks, lore, modules, monsterStatblocks, encounters,
    submodules, scenes, randomEncounterTables,
    upsertNPC, upsertPC, upsertFaction, upsertLocation, upsertLore, upsertSession,
  } = c;
  const planNext = usePlanNextSession();
  const itemsCtx = useItems();

  return useMemo(() => {
    // Makes a blank record, marks it a draft (left empty, it's removed) and opens it.
    const create = (tab: Tab, make: () => Promise<{ id: string } | undefined | null>) => async () => {
      const rec = await make();
      if (rec?.id) { markDraft(rec.id); h.openRecord(tab, rec.id); }
    };
    const nextSession = nextSessionNumber(sessions);
    const last = lastPlayed(sessions);

    const actions: PaletteItem[] = [
      { key: 'a:run', group: 'Actions', glyph: h.runMode ? '■' : '▶', label: h.runMode ? 'End session' : 'Start session', action: true, run: h.toggleRun },
      { key: 'a:prep', group: 'Actions', glyph: '❧', label: 'Prep the next session', action: true, run: async () => {
        const s = await planNext();
        if (s) h.openRecord('sessions', s.id);
      } },
      ...(h.runMode ? [{ key: 'a:tools', group: 'Actions', glyph: '⚔', label: 'Table tools: initiative, dice and notes', action: true, run: h.openSessionTools }] : []),
      { key: 'a:note', group: 'Actions', glyph: '✎', label: 'Quick note', detail: 'Saves to the Threads Inbox · ⌘.', action: true, run: h.openNote },
      { key: 'a:npc', group: 'Create', glyph: '❦', label: 'New NPC', action: true, run: create('cast', () => upsertNPC({ name: '', role: null, affiliation: null, status: 'active', description: null, hooks_motivations: null, dm_notes: null, location: null, first_session: null, met_by_pcs: false, faction_ids: [], statblock_id: null, world_id: null })) },
      { key: 'a:pc', group: 'Create', glyph: '❦', label: 'New player character', action: true, run: create('cast', () => upsertPC({ character_name: '', player_name: null, race: null, class: null, level: null, max_hp: null, armor_class: null, background: null, story_hooks: null, key_npcs: null, dm_notes: null, is_active: true, faction_ids: [], statblock_id: null })) },
      { key: 'a:faction', group: 'Create', glyph: '◈', label: 'New faction', action: true, run: create('cast', () => upsertFaction({ name: '', faction_type: 'other', overview: null, key_figures: null, agenda: null, dm_notes: null, world_id: null })) },
      { key: 'a:location', group: 'Create', glyph: '✦', label: 'New location', action: true, run: create('locations', () => upsertLocation({ name: '', location_type: 'landmark', region: null, parent_id: null, description: null, dm_notes: null, history: null, population: null, status: null, world_id: null })) },
      { key: 'a:lore', group: 'Create', glyph: '❡', label: 'New lore entry', action: true, run: create('lore', () => upsertLore({ title: '', category: null, content: null, dm_only: false, world_id: null })) },
      ...(itemsCtx ? [{ key: 'a:item', group: 'Create', glyph: '✠', label: 'New item', action: true, run: create('items', () => itemsCtx.saveItem(blankItem())) }] : []),
      { key: 'a:session', group: 'Create', glyph: '❧', label: `New session (#${nextSession})`, action: true, run: async () => {
        const s = await upsertSession(blankSession(nextSession));
        if (s?.id) h.openRecord('sessions', s.id);
      } },
      ...(last ? [{ key: 'a:recap', group: 'Actions', glyph: '✍', label: `Recap ${sessionName(last)}`, detail: 'What happened, what changed, what’s left open', run: () => h.openRecord('sessions', last.id) }] : []),
      { key: 'a:treasury', group: 'Go to', glyph: '◎', label: 'Party treasury', run: () => h.openRecord('items', 'treasury') },
      { key: 'a:house-rules', group: 'Go to', glyph: '§', label: 'House rules', run: () => {
        h.openView('settings');
        // Settings is one long page, so go on down to them once it's there.
        setTimeout(() => document.getElementById('house-rules')?.scrollIntoView({ block: 'start' }), 50);
      } },
      { key: 'a:keys', group: 'Actions', glyph: '⌨', label: 'Keyboard shortcuts', run: h.openShortcuts },
      { key: 'a:export', group: 'Actions', glyph: '⇩', label: 'Export campaign', detail: 'A .zip of Markdown, JSON and pictures to keep', action: true, run: h.openExport },
      { key: 'a:world', group: 'Actions', glyph: '⊕', label: 'Back to the world', run: h.backToWorld },
      ...CAMPAIGN_PLACES.map(p => ({ key: `go:${p.tab}:${p.view ?? ''}`, group: 'Go to', glyph: p.glyph, label: p.label, run: () => h.openView(p.tab, p.view) })),
    ];

    const records: PaletteItem[] = [
      ...sessions.map(s => ({ key: `s:${s.id}`, group: 'Sessions', glyph: '❧', label: sessionName(s),
        detail: s.status !== 'done' ? STATUS_LABEL[s.status] : s.session_date ?? undefined,
        keywords: join(s.summary, s.prep_notes, s.combats, s.loot_rewards, s.hooks_notes, s.dm_notes), run: () => h.openRecord('sessions', s.id) })),
      ...pcs.map(p => ({ key: `pc:${p.id}`, group: 'Player characters', glyph: '❦', label: p.character_name || 'Unnamed character',
        detail: join(p.race, p.class, p.player_name ? `· ${p.player_name}` : null) || undefined, keywords: join(p.player_name, p.background, p.story_hooks), run: () => h.openRecord('cast', p.id) })),
      ...npcs.map(n => ({ key: `npc:${n.id}`, group: 'NPCs', glyph: '❦', label: n.name || 'Unnamed NPC',
        detail: [n.role, n.faction_ids?.map(id => factions.find(f => f.id === id)?.name).filter(Boolean).join(', ') || n.affiliation].filter(Boolean).join(' · ') || undefined, keywords: join(n.description, n.personality, n.ideals, n.flaws, n.roleplay_notes, n.hooks_motivations, n.location), run: () => h.openRecord('cast', n.id) })),
      ...factions.map(f => ({ key: `f:${f.id}`, group: 'Factions', glyph: '◈', label: f.name || 'Unnamed faction', detail: f.faction_type ?? undefined,
        keywords: join(f.overview, f.key_figures, f.agenda), run: () => h.openRecord('cast', f.id) })),
      ...locations.map(l => ({ key: `l:${l.id}`, group: 'Locations', glyph: '✦', label: l.name || 'Unnamed location',
        detail: [l.location_type, l.region].filter(Boolean).join(' · ') || undefined, keywords: join(l.description, l.population_notes, l.economy_theme, l.economy, l.religion, l.defenses, l.key_locations, l.history), run: () => h.openRecord('locations', l.id) })),
      ...lore.map(e => ({ key: `lore:${e.id}`, group: 'Lore', glyph: '❡', label: e.title || 'Untitled entry', detail: e.category ?? undefined,
        keywords: join(e.content), run: () => h.openRecord('lore', e.id) })),
      ...(itemsCtx?.items ?? []).map(i => ({ key: `item:${i.id}`, group: 'Items', glyph: '✠', label: i.name || 'Untitled item', detail: itemLine(i) || undefined,
        keywords: join(i.description, i.value), run: () => h.openRecord('items', i.id) })),
      ...hooks.map(t => ({ key: `t:${t.id}`, group: 'Threads', glyph: '✧', label: t.title, detail: t.state ?? (t.is_active ? 'active' : 'resolved'),
        keywords: join(t.description, t.category), run: () => h.openRecord('threads', t.id) })),
      ...modules.map(m => ({ key: `m:${m.id}`, group: 'Modules', glyph: '◇', label: m.title, detail: `Chapter ${m.chapter ?? '?'} · ${m.status}`,
        keywords: join(m.synopsis, m.dm_notes), run: () => h.openRecord('modules', m.id) })),
      ...monsterStatblocks.map(s => ({ key: `sb:${s.id}`, group: 'Stat sheets', glyph: '⚔', label: s.name,
        detail: [s.creature_type, s.challenge_rating ? `CR ${s.challenge_rating}` : null].filter(Boolean).join(' · ') || undefined, keywords: join(s.tags), run: () => h.openRecord('combat', s.id, 'statblock') })),
      ...encounters.map(e => ({ key: `e:${e.id}`, group: 'Encounters', glyph: '⚔', label: e.name, detail: e.status ?? undefined,
        keywords: join(e.description), run: () => h.openRecord('combat', e.id, 'encounter') })),
      ...randomEncounterTables.map(t => ({ key: `rt:${t.id}`, group: 'Random tables', glyph: kindMeta(t.kind).glyph, label: t.name || 'Untitled table',
        detail: kindMeta(t.kind).label, keywords: join(t.subtitle, t.description), run: () => h.openRecord('combat', t.id, 'random') })),
      // Parts and scenes open as pages in their module, with the module (and part) as detail.
      ...submodules.flatMap(sub => {
        const mod = modules.find(m => m.id === sub.module_id);
        return mod ? [{ key: `sub:${sub.id}`, group: 'Parts', glyph: '▣', label: sub.title || 'Untitled part', detail: mod.title,
          keywords: join(sub.summary), run: () => h.openRecord('modules', mod.id, `submodule:${sub.id}`) }] : [];
      }),
      ...scenes.flatMap(sc => {
        const sub = submodules.find(x => x.id === sc.submodule_id);
        const mod = sub && modules.find(m => m.id === sub.module_id);
        return sub && mod ? [{ key: `scene:${sc.id}`, group: 'Scenes', glyph: '▸', label: sc.title || 'Untitled scene',
          detail: `${sub.title || 'Untitled part'} · ${mod.title}`, keywords: join(sc.summary, sc.read_aloud),
          run: () => h.openRecord('modules', mod.id, `submodule:${sc.id}`) }] : [];
      }),
    ];
    return [...actions, ...records];
  }, [h, planNext, sessions, pcs, npcs, locations, factions, hooks, lore, modules, monsterStatblocks, encounters,
      submodules, scenes, randomEncounterTables, itemsCtx,
      upsertNPC, upsertPC, upsertFaction, upsertLocation, upsertLore, upsertSession]);
}

const WORLD_PLACES: { tab: WorldTab; label: string; glyph: string }[] = [
  { tab: 'overview', label: 'World overview', glyph: '❖' },
  { tab: 'timeline', label: 'Timeline', glyph: '❂' },
  { tab: 'npcs', label: 'Cast', glyph: '❦' },
  { tab: 'locations', label: 'Locations', glyph: '✦' },
  { tab: 'lore', label: 'Lore', glyph: '❡' },
  { tab: 'combat', label: 'Encounters', glyph: '⚔' },
];

export function useWorldPaletteItems(h: {
  openShortcuts: () => void;
  openNewCampaign: () => void;
  /** Opens a record in the world's Encounters tab, on the view it lives in. */
  openCombat: (view: WorldCombatSubView, id: string) => void;
}): PaletteItem[] {
  const w = useWorld();
  const { npcs, factions, locations, lore, timeline, campaigns, bestiary, encounters, worldRandomEncounterTables, setWorldTab, setSelected, openCampaign,
    createNPC, createFaction, createLocation, createLoreEntry } = w;

  return useMemo(() => {
    const open = (tab: WorldTab, id: string) => { setWorldTab(tab); setSelected(tab, id); };
    const create = (tab: WorldTab, make: () => Promise<string | null>) => async () => {
      const id = await make();
      if (id) { markDraft(id); open(tab, id); }
    };
    const actions: PaletteItem[] = [
      { key: 'a:npc', group: 'Create', glyph: '❦', label: 'New NPC in canon', action: true, run: create('npcs', createNPC) },
      { key: 'a:faction', group: 'Create', glyph: '◈', label: 'New faction in canon', action: true, run: create('npcs', createFaction) },
      { key: 'a:location', group: 'Create', glyph: '✦', label: 'New location in canon', action: true, run: create('locations', createLocation) },
      { key: 'a:lore', group: 'Create', glyph: '❡', label: 'New lore entry in canon', action: true, run: create('lore', createLoreEntry) },
      { key: 'a:campaign', group: 'Create', glyph: '❧', label: 'New campaign', action: true, run: h.openNewCampaign },
      { key: 'a:keys', group: 'Actions', glyph: '⌨', label: 'Keyboard shortcuts', run: h.openShortcuts },
      ...WORLD_PLACES.map(p => ({ key: `go:${p.tab}`, group: 'Go to', glyph: p.glyph, label: p.label, run: () => setWorldTab(p.tab) })),
    ];
    const records: PaletteItem[] = [
      ...campaigns.map(c => ({ key: `c:${c.id}`, group: 'Campaigns', glyph: '❧', label: c.name, detail: c.archived ? 'archived' : c.status, run: () => openCampaign(c.id) })),
      ...npcs.map(n => ({ key: `npc:${n.id}`, group: 'NPCs', glyph: '❦', label: n.name || 'Unnamed NPC', detail: n.role || undefined, keywords: n.desc, run: () => open('npcs', n.id) })),
      ...factions.map(f => ({ key: `f:${f.id}`, group: 'Factions', glyph: '◈', label: f.name || 'Unnamed faction', detail: f.type || undefined, keywords: f.desc, run: () => open('npcs', f.id) })),
      ...locations.map(l => ({ key: `l:${l.id}`, group: 'Locations', glyph: '✦', label: l.name || 'Unnamed location', detail: l.type || undefined, keywords: join(l.desc, l.region, l.history), run: () => open('locations', l.id) })),
      ...lore.map(e => ({ key: `lore:${e.id}`, group: 'Lore', glyph: '❡', label: e.title || 'Untitled entry', keywords: e.desc, run: () => open('lore', e.id) })),
      ...timeline.map(t => ({ key: `tl:${t.id}`, group: 'Timeline', glyph: '❂', label: t.title, detail: t.date || undefined, keywords: t.desc, run: () => setWorldTab('timeline') })),
      ...bestiary.map(b => ({ key: `sb:${b.id}`, group: 'Stat sheets', glyph: '◆', label: b.name || 'Unnamed creature', detail: [b.type, b.cr && `CR ${b.cr}`].filter(Boolean).join(' · ') || undefined,
        run: () => h.openCombat('bestiary', b.id) })),
      ...encounters.map(e => ({ key: `e:${e.id}`, group: 'Encounters', glyph: '⚔', label: e.name || 'Untitled encounter', detail: e.difficulty || undefined,
        run: () => h.openCombat('encounter', e.id) })),
      ...worldRandomEncounterTables.map(t => ({ key: `rt:${t.id}`, group: 'Random tables', glyph: kindMeta(t.kind).glyph, label: t.name || 'Untitled table',
        detail: kindMeta(t.kind).label, run: () => h.openCombat('random', t.id) })),
    ];
    return [...actions, ...records];
  }, [h, npcs, factions, locations, lore, timeline, campaigns, bestiary, encounters, worldRandomEncounterTables, setWorldTab, setSelected, openCampaign,
      createNPC, createFaction, createLocation, createLoreEntry]);
}
