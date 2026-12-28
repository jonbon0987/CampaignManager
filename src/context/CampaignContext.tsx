import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import useLocalStorage from '../hooks/useLocalStorage';
import { useLinkableGlobals } from '../hooks/useLinkableGlobals';
import { useToast } from './ToastContext';
import { useDeletedToast } from '../hooks/useDeletedToast';
import { RESTORED_EVENT } from '../lib/trash';
import type { CampaignOverview } from '../types';
import { errorMessage } from '../lib/errors';
import type { Spellcasting } from '../lib/spellcasting';
import { NO_NPC_DETAILS, detailsOfLink, splitNpcDetails, withCampaignDetails, type NpcDetails } from '../lib/npcDetails';
import {
  Campaigns as CampaignsDB,
  CampaignNPCs as CampaignNPCsDB,
  CampaignLocations as CampaignLocationsDB,
  CampaignLore as CampaignLoreDB,
  Sessions as SessionsDB,
  PlayerCharacters as PlayerCharactersDB,
  NPCs as NPCsDB,
  Locations as LocationsDB,
  Factions as FactionsDB,
  Hooks as HooksDB,
  Ideas as IdeasDB,
  Lore as LoreDB,
  Modules as ModulesDB,
  Relationships as RelationshipsDB,
  Submodules as SubmodulesDB,
  Scenes as ScenesDB,
  ModuleSheets as ModuleSheetsDB,
  MonsterStatblocks as MonsterStatblocksDB,
  Encounters as EncountersDB,
  RandomEncounterTables as RandomEncounterTablesDB,
  ModuleDeps as ModuleDepsDB,
  SubmoduleDeps as SubmoduleDepsDB,
} from '../lib/db';
import type {
  Campaign, CampaignInsert,
  Session, SessionInsert,
  PlayerCharacter, PlayerCharacterInsert,
  NPC, NPCInsert,
  Location, LocationInsert,
  Faction, FactionInsert,
  Hook, HookInsert,
  Idea, IdeaInsert,
  LoreEntry, LoreEntryInsert,
  Module, ModuleInsert,
  CharacterRelationship, CharacterRelationshipInsert,
  Submodule, SubmoduleInsert,
  Scene, SceneInsert,
  ModuleSheet, ModuleSheetInsert,
  MonsterStatblock, MonsterStatblockInsert,
  Encounter, EncounterInsert,
  RandomEncounterTable, RandomEncounterTableInsert,
  ModuleDependency, ModuleDependencyInsert,
  SubmoduleDependency, SubmoduleDependencyInsert,
} from '../lib/database.types';

interface CampaignContextType {
  // Campaign management
  campaigns: Campaign[];
  selectedCampaignId: string | null;
  selectedCampaign: Campaign | null;
  createCampaign: (name: string, description?: string) => Promise<Campaign>;
  updateCampaign: (id: string, data: Partial<CampaignInsert>) => Promise<void>;
  deleteCampaign: (id: string) => Promise<void>;
  switchCampaign: (id: string) => void;

  // Campaign overview (derived from selectedCampaign, stored in DB)
  overview: CampaignOverview;
  setOverview: (o: CampaignOverview | ((prev: CampaignOverview) => CampaignOverview)) => void;

  // DB-backed entities
  sessions: Session[];
  pcs: PlayerCharacter[];
  // npcs = campaign-specific + linked global NPCs (for backwards-compatible consumers)
  npcs: NPC[];
  globalNPCs: NPC[];          // global pool (campaign_id IS NULL)
  linkedNPCIds: string[];     // IDs of global NPCs linked to current campaign
  // locations = campaign-specific + linked global locations
  locations: Location[];
  globalLocations: Location[];
  linkedLocationIds: string[];
  factions: Faction[];
  hooks: Hook[];              // Threads — plot threads with a lifecycle state
  ideas: Idea[];             // raw inbox notes; promote turns one into a Thread
  // lore = campaign-specific + linked global (canon) lore
  lore: LoreEntry[];
  globalLore: LoreEntry[];    // global/canon pool (campaign_id IS NULL)
  linkedLoreIds: string[];    // IDs of canon lore linked to current campaign
  modules: Module[];
  relationships: CharacterRelationship[];

  loading: boolean;
  error: string | null;

  // Sessions
  upsertSession: (s: Omit<SessionInsert, 'campaign_id'> & { id?: string }) => Promise<Session>;
  /** Changes only the fields given (a status change, say), leaving the rest. */
  updateSession: (id: string, patch: Partial<Omit<SessionInsert, 'campaign_id'>>) => Promise<Session>;
  deleteSession: (id: string) => Promise<void>;

  // Player Characters
  upsertPC: (pc: Omit<PlayerCharacterInsert, 'campaign_id'> & { id?: string }) => Promise<PlayerCharacter>;
  /** Changes only the fields given on one player character. */
  updatePC: (id: string, patch: Partial<Omit<PlayerCharacterInsert, 'campaign_id'>>) => Promise<PlayerCharacter>;
  deletePC: (id: string) => Promise<void>;

  // NPCs — scope: 'campaign' creates campaign-specific, 'global' creates in global pool
  upsertNPC: (npc: Omit<NPCInsert, 'campaign_id'> & { id?: string }, scope?: 'campaign' | 'global') => Promise<NPC>;
  /** Sets where an NPC is found (null: nowhere), leaving the rest of them as it is. */
  setNPCLocation: (id: string, locationId: string | null) => Promise<void>;
  deleteNPC: (id: string) => Promise<void>;
  /** `details`: what this campaign already knows about them, for an NPC it's just published to canon. */
  linkNPCToCampaign: (npcId: string, details?: NpcDetails) => Promise<void>;
  unlinkNPCFromCampaign: (npcId: string) => Promise<void>;

  // Locations
  upsertLocation: (loc: Omit<LocationInsert, 'campaign_id'> & { id?: string }, scope?: 'campaign' | 'global') => Promise<Location>;
  deleteLocation: (id: string) => Promise<void>;
  linkLocationToCampaign: (locationId: string) => Promise<void>;
  unlinkLocationFromCampaign: (locationId: string) => Promise<void>;

  // Factions
  upsertFaction: (f: Omit<FactionInsert, 'campaign_id'> & { id?: string }) => Promise<Faction>;
  deleteFaction: (id: string) => Promise<void>;

  // Hooks (Threads)
  upsertHook: (h: Omit<HookInsert, 'campaign_id'> & { id?: string }) => Promise<Hook | undefined>;
  deleteHook: (id: string) => Promise<void>;

  // Ideas (inbox)
  upsertIdea: (i: Omit<IdeaInsert, 'campaign_id'> & { id?: string }) => Promise<Idea | undefined>;
  deleteIdea: (id: string) => Promise<void>;
  /** Promote an idea into a new Thread (hook); links the idea and returns the new hook. */
  promoteIdea: (idea: Idea, kind: string) => Promise<Hook | undefined>;

  // Lore entries — scope: 'campaign' creates campaign-specific, 'global' publishes to canon
  upsertLore: (e: Omit<LoreEntryInsert, 'campaign_id'> & { id?: string }, scope?: 'campaign' | 'global') => Promise<LoreEntry>;
  deleteLore: (id: string) => Promise<void>;
  linkLoreToCampaign: (loreId: string) => Promise<void>;
  unlinkLoreFromCampaign: (loreId: string) => Promise<void>;

  // Modules
  upsertModule: (m: Omit<ModuleInsert, 'campaign_id'> & { id?: string }) => Promise<Module | undefined>;
  deleteModule: (id: string) => Promise<void>;

  // Character relationships
  upsertRelationship: (r: Omit<CharacterRelationshipInsert, 'campaign_id'> & { id?: string }) => Promise<void>;
  deleteRelationship: (id: string) => Promise<void>;

  // Submodules
  submodules: Submodule[];
  loadSubmodules: (moduleId: string) => Promise<void>;
  upsertSubmodule: (s: SubmoduleInsert & { id?: string }) => Promise<Submodule | undefined>;
  deleteSubmodule: (id: string, moduleId: string) => Promise<void>;

  // Scenes
  scenes: Scene[];
  loadScenes: (submoduleId: string) => Promise<void>;
  upsertScene: (s: SceneInsert & { id?: string }) => Promise<Scene | undefined>;
  deleteScene: (id: string, submoduleId: string) => Promise<void>;

  /** Load every submodule + scene in the campaign (the AI assistant needs the whole tree). */
  loadModuleTree: () => Promise<void>;

  // Module Sheets
  moduleSheets: ModuleSheet[];
  loadModuleSheets: (moduleId: string) => Promise<void>;
  upsertModuleSheet: (s: ModuleSheetInsert & { id?: string }) => Promise<void>;
  deleteModuleSheet: (id: string, moduleId: string) => Promise<void>;

  // Monster Statblocks
  monsterStatblocks: MonsterStatblock[];
  upsertMonsterStatblock: (m: Omit<MonsterStatblockInsert, 'campaign_id'> & { id?: string }) => Promise<MonsterStatblock>;
  deleteMonsterStatblock: (id: string) => Promise<void>;
  /** A stat sheet's spells only: a use or slot ticked off at the table. Shows at once, saves behind. */
  setStatblockSpellcasting: (id: string, spellcasting: Spellcasting | null) => void;

  // Encounters
  encounters: Encounter[];
  upsertEncounter: (e: Omit<EncounterInsert, 'campaign_id'> & { id?: string }) => Promise<Encounter>;
  deleteEncounter: (id: string) => Promise<void>;

  // Random encounter tables
  randomEncounterTables: RandomEncounterTable[];
  upsertRandomEncounterTable: (t: Omit<RandomEncounterTableInsert, 'campaign_id'> & { id?: string }) => Promise<RandomEncounterTable>;
  deleteRandomEncounterTable: (id: string) => Promise<void>;

  // Module Dependencies
  moduleDeps: ModuleDependency[];
  loadModuleDeps: (campaignId: string) => Promise<void>;
  upsertModuleDep: (dep: ModuleDependencyInsert & { id?: string }) => Promise<void>;
  deleteModuleDep: (id: string) => Promise<void>;

  // Submodule Dependencies
  submoduleDeps: SubmoduleDependency[];
  loadSubmoduleDeps: (moduleId: string) => Promise<void>;
  upsertSubmoduleDep: (dep: SubmoduleDependencyInsert & { id?: string }) => Promise<void>;
  deleteSubmoduleDep: (id: string) => Promise<void>;
}

const CampaignContext = createContext<CampaignContextType | null>(null);

export function CampaignProvider({ children, campaignId, worldId }: { children: ReactNode; campaignId?: string | null; worldId?: string | null }) {
  const toast = useToast();

  /** Wrap an async mutation with error toast. Re-throws so callers can still catch. */
  const withToast = useCallback(<T extends unknown[], R>(
    fn: (...args: T) => Promise<R>,
    successMsg?: string,
  ) => {
    return async (...args: T): Promise<R> => {
      try {
        const result = await fn(...args);
        if (successMsg) toast(successMsg, 'success');
        return result;
      } catch (err) {
        toast(errorMessage(err), 'error');
        throw err;
      }
    };
  }, [toast]);

  /** Like withToast for a delete (id first): the toast offers Undo. */
  const deletedToast = useDeletedToast();
  const withUndo = useCallback(<T extends [string, ...unknown[]], R>(
    fn: (...args: T) => Promise<R>,
    table: string,
    successMsg: string,
  ) => {
    return async (...args: T): Promise<R> => {
      try {
        const result = await fn(...args);
        deletedToast(successMsg, table, args[0]);
        return result;
      } catch (err) {
        toast(errorMessage(err), 'error');
        throw err;
      }
    };
  }, [toast, deletedToast]);

  // Campaign list + selected campaign (persisted in localStorage)
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [storedCampaignId, setSelectedCampaignId] = useLocalStorage<string | null>('dnd-selected-campaign-id', null);
  // The URL's campaign wins from the first render. Starting on the last-used one and
  // switching a moment later loads both, and whichever answer lands last gets shown.
  const selectedCampaignId = campaignId ?? storedCampaignId;
  const selectedIdRef = useRef(selectedCampaignId);
  useEffect(() => { selectedIdRef.current = selectedCampaignId; });

  // Campaign-scoped entities
  const [sessions, setSessions] = useState<Session[]>([]);
  const [pcs, setPCs] = useState<PlayerCharacter[]>([]);
  const [factions, setFactions] = useState<Faction[]>([]);
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [relationships, setRelationships] = useState<CharacterRelationship[]>([]);
  const [submodules, setSubmodules] = useState<Submodule[]>([]);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [moduleSheets, setModuleSheets] = useState<ModuleSheet[]>([]);
  const [monsterStatblocks, setMonsterStatblocks] = useState<MonsterStatblock[]>([]);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [randomEncounterTables, setRandomEncounterTables] = useState<RandomEncounterTable[]>([]);
  const [moduleDeps, setModuleDeps] = useState<ModuleDependency[]>([]);
  const [submoduleDeps, setSubmoduleDeps] = useState<SubmoduleDependency[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // The world the selected campaign belongs to. The canon (global) pools must be
  // scoped to it so a campaign's imports/linking only reference its own world's
  // data, not every world's. Null for a campaign not yet linked to a world →
  // getGlobal falls back to the unscoped pool.
  const selectedWorldId = useMemo(
    () => worldId ?? campaigns.find(c => c.id === selectedCampaignId)?.world_id ?? null,
    [worldId, campaigns, selectedCampaignId],
  );

  // The campaigns list is scoped to the active world so the Topbar switcher only
  // ever shows (and switches between) campaigns from the world you're in — never
  // another world's. Kept in a ref so the many callbacks that reload the list
  // (create/update/delete/overview) can read the current world without each
  // needing it in their dependency arrays. Undefined → unscoped fallback.
  const worldIdRef = useRef<string | null | undefined>(worldId);
  useEffect(() => { worldIdRef.current = worldId; });
  const sessionsRef = useRef(sessions);
  useEffect(() => { sessionsRef.current = sessions; });

  // NPCs and Locations share the "linkable globals" pattern: campaign-specific
  // rows + a global pool that campaigns opt into. One generic hook backs both.
  // Whether the party has met a canon NPC, and how they feel about it, is each
  // campaign's own, so it's kept on the link and laid over the shared row.
  const [npcDetails, setNpcDetails] = useState<ReadonlyMap<string, NpcDetails>>(new Map());
  const npcStore = useLinkableGlobals<NPC, NPCInsert>({
    getByCampaign: NPCsDB.getByCampaign,
    getGlobal: () => selectedWorldId ? NPCsDB.getGlobal(selectedWorldId) : Promise.resolve([]),
    getLinkedIds: async campaignId => {
      const links = await CampaignNPCsDB.getLinks(campaignId);
      if (campaignId === selectedIdRef.current) setNpcDetails(new Map(links.map(l => [l.npc_id, detailsOfLink(l)])));
      return links.map(l => l.npc_id);
    },
    upsert: NPCsDB.upsert,
    remove: NPCsDB.delete,
    link: CampaignNPCsDB.link,
    unlink: CampaignNPCsDB.unlink,
  }, selectedCampaignId);

  const locationStore = useLinkableGlobals<Location, LocationInsert>({
    getByCampaign: LocationsDB.getByCampaign,
    getGlobal: () => selectedWorldId ? LocationsDB.getGlobal(selectedWorldId) : Promise.resolve([]),
    getLinkedIds: CampaignLocationsDB.getLinkedLocationIds,
    upsert: LocationsDB.upsert,
    remove: LocationsDB.delete,
    link: CampaignLocationsDB.link,
    unlink: CampaignLocationsDB.unlink,
  }, selectedCampaignId);

  // Lore shares the same linkable-globals pattern: campaign-local entries +
  // a canon pool (campaign_id IS NULL) a campaign imports via campaign_lore.
  const loreStore = useLinkableGlobals<LoreEntry, LoreEntryInsert>({
    getByCampaign: LoreDB.getByCampaign,
    getGlobal: () => selectedWorldId ? LoreDB.getGlobal(selectedWorldId) : Promise.resolve([]),
    getLinkedIds: CampaignLoreDB.getLinkedLoreIds,
    upsert: LoreDB.upsert,
    remove: LoreDB.delete,
    link: CampaignLoreDB.link,
    unlink: CampaignLoreDB.unlink,
  }, selectedCampaignId);

  // Stable refresh fns (used in loadAll's dependency array)
  const refreshNPCStore = npcStore.refresh;
  const refreshLocationStore = locationStore.refresh;
  const refreshLoreStore = loreStore.refresh;

  // Merged arrays for backwards-compatible consumers: campaign-specific + linked global
  const npcItems = npcStore.items;
  const npcs = useMemo(() => withCampaignDetails(npcItems, npcDetails), [npcItems, npcDetails]);
  const globalNPCs = npcStore.globalItems;
  const linkedNPCIds = npcStore.linkedIds;
  const locations = locationStore.items;
  const globalLocations = locationStore.globalItems;
  const linkedLocationIds = locationStore.linkedIds;
  const lore = loreStore.items;
  const globalLore = loreStore.globalItems;
  const linkedLoreIds = loreStore.linkedIds;

  // Overview derived from the selected campaign (null-safe)
  const selectedCampaign = useMemo(
    () => campaigns.find(c => c.id === selectedCampaignId) ?? null,
    [campaigns, selectedCampaignId]
  );

  const overview: CampaignOverview = useMemo(() => ({
    title: selectedCampaign?.title ?? '',
    plotSummary: selectedCampaign?.plot_summary ?? '',
    majorCharacters: selectedCampaign?.major_characters ?? '',
    worldInfo: selectedCampaign?.world_info ?? '',
    party: selectedCampaign?.party ?? '',
  }), [selectedCampaign]);

  // setOverview saves to the campaigns table
  const setOverview = useCallback(async (
    o: CampaignOverview | ((prev: CampaignOverview) => CampaignOverview)
  ) => {
    if (!selectedCampaignId || !selectedCampaign) return;
    const next = typeof o === 'function' ? o(overview) : o;
    await CampaignsDB.upsert({
      id: selectedCampaignId,
      name: next.title || selectedCampaign.name,
      description: selectedCampaign.description,
      sort_order: selectedCampaign.sort_order,
      title: next.title,
      plot_summary: next.plotSummary,
      major_characters: next.majorCharacters,
      world_info: next.worldInfo,
    });
    setCampaigns(await CampaignsDB.getAll(worldIdRef.current ?? undefined));
  }, [selectedCampaignId, selectedCampaign, overview]);

  // Phase 1: load campaigns list
  const loadCampaigns = useCallback(async () => {
    try {
      const all = await CampaignsDB.getAll(worldIdRef.current ?? undefined);
      setCampaigns(all);
      setSelectedCampaignId(prev => {
        if (prev && all.find(c => c.id === prev)) return prev;
        return all[0]?.id ?? null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load campaigns');
    }
  }, [setSelectedCampaignId]);

  // Phase 2: load all campaign-scoped data
  /** Loads the campaign's data. Quietly (no loading screen) when reloading what's already shown. */
  const loadSeq = useRef(0);
  const loadAll = useCallback(async (campaignId: string, quiet = false) => {
    // Only the latest load counts: an older one finishing late mustn't overwrite it.
    const seq = ++loadSeq.current;
    const current = () => seq === loadSeq.current;
    const keep = async <T,>(read: Promise<T>, set: (v: T) => void) => {
      const value = await read;
      if (current()) set(value);
    };
    if (!quiet) setLoading(true);
    setError(null);
    try {
      const [s, p, , , f, h, m, r] = await Promise.all([
        SessionsDB.getAll(campaignId),
        PlayerCharactersDB.getAll(campaignId),
        refreshNPCStore(campaignId),
        refreshLocationStore(campaignId),
        FactionsDB.getAll(campaignId),
        HooksDB.getAll(campaignId),
        ModulesDB.getAll(campaignId),
        RelationshipsDB.getAll(campaignId),
      ]);
      if (!current()) return;
      setSessions(s);
      setPCs(p);
      setFactions(f);
      setHooks(h);
      setModules(m);
      setRelationships(r);
      // campaign_lore, ideas, monster_statblocks and encounters require migrations first
      try {
        await refreshLoreStore(campaignId);
      } catch {
        // campaign_lore table doesn't exist yet — apply migration 0025
      }
      try {
        await keep(IdeasDB.getAll(campaignId), setIdeas);
      } catch {
        // ideas table doesn't exist yet — apply migration 0026
      }
      try {
        await keep(MonsterStatblocksDB.getAll(campaignId), setMonsterStatblocks);
      } catch {
        // table doesn't exist yet — silently ignore until migration is applied
      }
      try {
        await keep(EncountersDB.getAll(campaignId), setEncounters);
      } catch {
        // table doesn't exist yet — silently ignore until migration is applied
      }
      try {
        await keep(RandomEncounterTablesDB.getAll(campaignId), setRandomEncounterTables);
      } catch {
        // random_encounter_tables doesn't exist yet — apply migration 0029
      }
      try {
        await keep(ModuleDepsDB.getByCampaign(campaignId), setModuleDeps);
      } catch {
        // table doesn't exist yet — silently ignore until migration is applied
      }
    } catch (e) {
      if (current()) setError(e instanceof Error ? e.message : 'Failed to load data');
    } finally {
      // A newer load takes over the spinner, so it's the one to end it.
      if (current()) setLoading(false);
    }
  }, [refreshNPCStore, refreshLocationStore, refreshLoreStore]);

  // One-time migration: move localStorage overview to DB
  const migrateLocalStorageOverview = useCallback(async (campaignId: string, campaign: Campaign) => {
    const legacyKey = 'dnd-campaign-overview';
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as CampaignOverview;
      if (!parsed.title && !parsed.plotSummary && !parsed.majorCharacters && !parsed.worldInfo) return;
      // Only migrate if the campaign has no overview data yet
      if (campaign.title || campaign.plot_summary || campaign.major_characters || campaign.world_info) return;
      await CampaignsDB.upsert({
        id: campaignId,
        name: campaign.name,
        description: campaign.description,
        sort_order: campaign.sort_order,
        title: parsed.title || null,
        plot_summary: parsed.plotSummary || null,
        major_characters: parsed.majorCharacters || null,
        world_info: parsed.worldInfo || null,
      });
      localStorage.removeItem(legacyKey);
      setCampaigns(await CampaignsDB.getAll(worldIdRef.current ?? undefined));
    } catch {
      // migration failure is non-fatal
    }
  }, []);

  // The world flow (WorldContext) opens a campaign by id via the `campaignId`
  // prop. CampaignContext keeps its own selection in a separate localStorage key,
  // so without this sync a freshly-opened (or just-created) campaign wouldn't
  // actually be selected — the overview would show the wrong/stale campaign or
  // "Untitled Campaign". Depends ONLY on `campaignId`: each open re-syncs, but the
  // in-view CampaignSelector (Topbar) can still switch campaigns without being
  // reverted. Declared before loadCampaigns so it wins the initial selection.
  useEffect(() => {
    if (campaignId) setSelectedCampaignId(campaignId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  useEffect(() => { loadCampaigns(); }, [loadCampaigns]);

  useEffect(() => {
    if (!selectedCampaignId) return;
    loadAll(selectedCampaignId);
  }, [selectedCampaignId, loadAll]);

  // Re-scope the canon (global) pools when the campaign's world resolves or
  // changes. loadAll already refreshes on campaign change; this additionally
  // covers world_id becoming known *after* selection (e.g. the campaign was
  // selected before the campaigns list finished loading), so the pools don't
  // stay on the unscoped all-worlds fetch.
  useEffect(() => {
    if (!selectedCampaignId) return;
    refreshNPCStore(selectedCampaignId);
    refreshLocationStore(selectedCampaignId);
    refreshLoreStore(selectedCampaignId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedWorldId]);

  // Run localStorage migration after campaigns load and a campaign is selected
  useEffect(() => {
    if (!selectedCampaignId || campaigns.length === 0) return;
    const campaign = campaigns.find(c => c.id === selectedCampaignId);
    if (campaign) migrateLocalStorageOverview(selectedCampaignId, campaign);
  }, [selectedCampaignId, campaigns, migrateLocalStorageOverview]);


  // ---- Campaign management ----
  const createCampaign = useCallback(async (name: string, description?: string): Promise<Campaign> => {
    const maxOrder = campaigns.reduce((max, c) => Math.max(max, c.sort_order), -1);
    const campaign = await CampaignsDB.upsert({ name, description: description ?? null, sort_order: maxOrder + 1, title: name, plot_summary: description ?? null, major_characters: null, world_info: null, world_id: worldIdRef.current ?? null });
    const all = await CampaignsDB.getAll(worldIdRef.current ?? undefined);
    setCampaigns(all);
    return campaign;
  }, [campaigns]);

  const updateCampaign = useCallback(async (id: string, data: Partial<CampaignInsert>) => {
    const existing = campaigns.find(c => c.id === id);
    if (!existing) return;
    // Shown at once, so a control doesn't snap back while the write is under way.
    setCampaigns(prev => prev.map(c => (c.id === id ? { ...c, ...data } : c)));
    try {
      await CampaignsDB.upsert({ id, name: existing.name, description: existing.description, sort_order: existing.sort_order, title: existing.title, plot_summary: existing.plot_summary, major_characters: existing.major_characters, world_info: existing.world_info, ...data });
    } catch (err) {
      setCampaigns(prev => prev.map(c => (c.id === id ? existing : c)));
      throw err;
    }
    setCampaigns(await CampaignsDB.getAll(worldIdRef.current ?? undefined));
  }, [campaigns]);

  const deleteCampaign = useCallback(async (id: string) => {
    await CampaignsDB.delete(id);
    const all = await CampaignsDB.getAll(worldIdRef.current ?? undefined);
    setCampaigns(all);
    // If we deleted the selected campaign, switch to the first available
    if (id === selectedCampaignId) {
      setSelectedCampaignId(all[0]?.id ?? null);
    }
  }, [selectedCampaignId, setSelectedCampaignId]);

  const switchCampaign = useCallback((id: string) => {
    setSelectedCampaignId(id);
  }, [setSelectedCampaignId]);

  // ---- Sessions ----
  const upsertSession = useCallback(async (s: Omit<SessionInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return {} as Session;
    const result = await SessionsDB.upsert({ ...s, campaign_id: selectedCampaignId });
    setSessions(await SessionsDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const updateSession = useCallback(async (id: string, patch: Partial<Omit<SessionInsert, 'campaign_id'>>) => {
    // Shown at once, and not replaced by the row the write returns: two quick
    // edits (a date, then a time) can come back out of order, and the older row
    // would wipe the newer edit from the screen though both were saved.
    const changed = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const before = sessionsRef.current.find(r => r.id === id);
    setSessions(prev => prev.map(r => (r.id === id ? { ...r, ...changed } as Session : r)));
    try {
      const result = await SessionsDB.update(id, patch);
      setSessions(prev => prev.map(r => (r.id === id ? { ...r, updated_at: result.updated_at } : r)));
      return result;
    } catch (err) {
      if (before) {
        const undone = Object.fromEntries(Object.keys(changed).map(k => [k, before[k as keyof Session]]));
        setSessions(prev => prev.map(r => (r.id === id ? { ...r, ...undone } as Session : r)));
      }
      throw err;
    }
  }, []);

  const deleteSession = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await SessionsDB.delete(id);
    setSessions(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // ---- Player Characters ----
  const upsertPC = useCallback(async (pc: Omit<PlayerCharacterInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return {} as PlayerCharacter;
    const result = await PlayerCharactersDB.upsert({ ...pc, campaign_id: selectedCampaignId });
    setPCs(await PlayerCharactersDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const updatePC = useCallback(async (id: string, patch: Partial<Omit<PlayerCharacterInsert, 'campaign_id'>>) => {
    const result = await PlayerCharactersDB.update(id, patch);
    setPCs(prev => prev.map(r => (r.id === id ? result : r)));
    return result;
  }, []);

  const deletePC = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await PlayerCharactersDB.delete(id);
    setPCs(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // ---- NPCs & Locations ----
  // Backed by the generic useLinkableGlobals stores declared above; these
  // aliases preserve the existing CampaignContext API surface.
  const saveNPC = npcStore.upsert;
  const upsertNPC = useCallback(async (npc: Omit<NPCInsert, 'campaign_id'> & { id?: string }, scope: 'campaign' | 'global' = 'campaign'): Promise<NPC> => {
    if (!npc.id || !selectedCampaignId || !linkedNPCIds.includes(npc.id)) return saveNPC(npc, scope);
    // A canon NPC stays canon, whoever's saving it, and what this campaign alone
    // knows about them goes on its link. The link goes first: the save reloads it.
    const current = npcDetails.get(npc.id) ?? NO_NPC_DETAILS;
    const { details, shared } = splitNpcDetails(npc, current);
    if (details.met_by_pcs !== current.met_by_pcs || details.disposition !== current.disposition) {
      await CampaignNPCsDB.setDetails(selectedCampaignId, npc.id, details);
    }
    const saved = await saveNPC(shared as typeof npc, 'global');
    return { ...saved, ...details };
  }, [selectedCampaignId, linkedNPCIds, npcDetails, saveNPC]);
  const setNPCLocation = useCallback(async (id: string, locationId: string | null) => {
    if (!selectedCampaignId) return;
    await NPCsDB.update(id, { location_id: locationId });
    await refreshNPCStore(selectedCampaignId);
  }, [selectedCampaignId, refreshNPCStore]);
  const deleteNPC = npcStore.remove;
  const linkNPC = npcStore.link;
  const linkNPCToCampaign = useCallback(async (npcId: string, details?: NpcDetails) => {
    // Details first: the NPC appears in the list the moment it's linked, and an
    // editor opening on it reads them once, as it mounts.
    if (details && selectedCampaignId) {
      await CampaignNPCsDB.link(selectedCampaignId, npcId, details);
      setNpcDetails(prev => new Map(prev).set(npcId, details));
    }
    await linkNPC(npcId);
  }, [linkNPC, selectedCampaignId]);
  const unlinkNPCFromCampaign = npcStore.unlink;

  const upsertLocation = locationStore.upsert;
  const deleteLocation = locationStore.remove;
  const linkLocationToCampaign = locationStore.link;
  const unlinkLocationFromCampaign = locationStore.unlink;

  // ---- Factions ----
  const upsertFaction = useCallback(async (f: Omit<FactionInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return {} as Faction;
    const result = await FactionsDB.upsert({ ...f, campaign_id: selectedCampaignId });
    setFactions(await FactionsDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const deleteFaction = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await FactionsDB.delete(id);
    setFactions(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // ---- Hooks (Threads) ----
  const upsertHook = useCallback(async (h: Omit<HookInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return undefined;
    const result = await HooksDB.upsert({ ...h, campaign_id: selectedCampaignId });
    setHooks(await HooksDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const deleteHook = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await HooksDB.delete(id);
    setHooks(prev => prev.filter(r => r.id !== id));
    // An idea promoted to this thread goes back to the Inbox (the column is
    // ON DELETE SET NULL); show it there without a reload.
    setIdeas(prev => prev.map(i => (i.promoted_hook_id === id ? { ...i, promoted_hook_id: null } : i)));
  }, [selectedCampaignId]);

  // ---- Ideas (inbox) ----
  const upsertIdea = useCallback(async (i: Omit<IdeaInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return undefined;
    const result = await IdeasDB.upsert({ ...i, campaign_id: selectedCampaignId });
    setIdeas(await IdeasDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const deleteIdea = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await IdeasDB.delete(id);
    setIdeas(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // Promote an idea → create a seed Thread (hook) titled from the idea, link it back.
  const promoteIdea = useCallback(async (idea: Idea, kind: string) => {
    if (!selectedCampaignId) return undefined;
    const title = idea.text.trim().split(/\s+/).slice(0, 8).join(' ') || 'New thread';
    const hook = await HooksDB.upsert({
      campaign_id: selectedCampaignId,
      title,
      category: kind,
      description: idea.text,
      state: 'seed',
      last_updated_session: null,
      is_active: true,
      dm_only_notes: null,
    });
    await IdeasDB.upsert({
      id: idea.id,
      campaign_id: selectedCampaignId,
      text: idea.text,
      tag: idea.tag,
      promoted_hook_id: hook.id,
    });
    setHooks(await HooksDB.getAll(selectedCampaignId));
    setIdeas(await IdeasDB.getAll(selectedCampaignId));
    return hook;
  }, [selectedCampaignId]);

  // ---- Lore (linkable globals: campaign-local + linked canon) ----
  const upsertLore = loreStore.upsert;
  const deleteLore = loreStore.remove;
  const linkLoreToCampaign = loreStore.link;
  const unlinkLoreFromCampaign = loreStore.unlink;

  // ---- Modules ----
  const upsertModule = useCallback(async (m: Omit<ModuleInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return undefined;
    const mod = await ModulesDB.upsert({ ...m, campaign_id: selectedCampaignId });
    setModules(await ModulesDB.getAll(selectedCampaignId));
    return mod;
  }, [selectedCampaignId]);

  const deleteModule = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await ModulesDB.delete(id);
    setModules(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // ---- Relationships ----
  const upsertRelationship = useCallback(async (rel: Omit<CharacterRelationshipInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return;
    await RelationshipsDB.upsert({ ...rel, campaign_id: selectedCampaignId });
    setRelationships(await RelationshipsDB.getAll(selectedCampaignId));
  }, [selectedCampaignId]);

  const deleteRelationship = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await RelationshipsDB.delete(id);
    setRelationships(prev => prev.filter(r => r.id !== id));
  }, [selectedCampaignId]);

  // ---- Submodules ----
  // The submodule/scene lists are loaded a parent at a time by the module
  // screens, but loadModuleTree can fill them campaign-wide for the AI
  // assistant. So every refresh below swaps out only the rows belonging to the
  // parent it just re-read, leaving any other parent's rows in place.
  const loadSubmodules = useCallback(async (moduleId: string) => {
    const fresh = await SubmodulesDB.getByModule(moduleId);
    setSubmodules(prev => [...prev.filter(s => s.module_id !== moduleId), ...fresh]);
  }, []);

  const upsertSubmodule = useCallback(async (s: SubmoduleInsert & { id?: string }) => {
    const saved = await SubmodulesDB.upsert(s);
    const fresh = await SubmodulesDB.getByModule(s.module_id);
    setSubmodules(prev => [...prev.filter(r => r.module_id !== s.module_id), ...fresh]);
    return saved;
  }, []);

  const deleteSubmodule = useCallback(async (id: string, moduleId: string) => {
    await SubmodulesDB.delete(id);
    const fresh = await SubmodulesDB.getByModule(moduleId);
    setSubmodules(prev => [...prev.filter(r => r.module_id !== moduleId), ...fresh]);
    // Cascades in the DB — drop the orphaned scenes from local state too.
    setScenes(prev => prev.filter(sc => sc.submodule_id !== id));
  }, []);

  // ---- Scenes ----
  const loadScenes = useCallback(async (submoduleId: string) => {
    const fresh = await ScenesDB.getBySubmodule(submoduleId);
    setScenes(prev => [...prev.filter(s => s.submodule_id !== submoduleId), ...fresh]);
  }, []);

  const upsertScene = useCallback(async (s: SceneInsert & { id?: string }) => {
    const saved = await ScenesDB.upsert(s);
    const fresh = await ScenesDB.getBySubmodule(s.submodule_id);
    setScenes(prev => [...prev.filter(r => r.submodule_id !== s.submodule_id), ...fresh]);
    return saved;
  }, []);

  const deleteScene = useCallback(async (id: string, submoduleId: string) => {
    await ScenesDB.delete(id);
    const fresh = await ScenesDB.getBySubmodule(submoduleId);
    setScenes(prev => [...prev.filter(r => r.submodule_id !== submoduleId), ...fresh]);
  }, []);

  /**
   * Load every submodule and scene in the campaign at once. The module screens
   * only ever need one branch at a time, but the AI assistant has to see the
   * whole tree to match existing records instead of duplicating them.
   */
  const loadModuleTree = useCallback(async () => {
    if (!selectedCampaignId) return;
    const subs = await SubmodulesDB.getByCampaign(selectedCampaignId);
    setSubmodules(subs);
    setScenes(await ScenesDB.getBySubmodules(subs.map(s => s.id)));
  }, [selectedCampaignId]);

  // Deleted records came back (Undo, or Recently deleted): reload what's shown.
  useEffect(() => {
    if (!selectedCampaignId) return;
    const reload = () => { void loadAll(selectedCampaignId, true); void loadModuleTree(); };
    window.addEventListener(RESTORED_EVENT, reload);
    return () => window.removeEventListener(RESTORED_EVENT, reload);
  }, [selectedCampaignId, loadAll, loadModuleTree]);

  // ---- Module Sheets ----
  const loadModuleSheets = useCallback(async (moduleId: string) => {
    setModuleSheets(await ModuleSheetsDB.getByModule(moduleId));
  }, []);

  const upsertModuleSheet = useCallback(async (s: ModuleSheetInsert & { id?: string }) => {
    await ModuleSheetsDB.upsert(s);
    setModuleSheets(await ModuleSheetsDB.getByModule(s.module_id));
  }, []);

  const deleteModuleSheet = useCallback(async (id: string, moduleId: string) => {
    await ModuleSheetsDB.delete(id);
    setModuleSheets(await ModuleSheetsDB.getByModule(moduleId));
  }, []);

  // ---- Encounters ----
  const upsertEncounter = useCallback(async (e: Omit<EncounterInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return {} as Encounter;
    const result = await EncountersDB.upsert({ ...e, campaign_id: selectedCampaignId });
    setEncounters(await EncountersDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const deleteEncounter = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await EncountersDB.delete(id);
    setEncounters(prev => prev.filter(e => e.id !== id));
  }, [selectedCampaignId]);

  // ---- Random encounter tables ----
  const upsertRandomEncounterTable = useCallback(async (t: Omit<RandomEncounterTableInsert, 'campaign_id'> & { id?: string }) => {
    if (!selectedCampaignId) return {} as RandomEncounterTable;
    const result = await RandomEncounterTablesDB.upsert({ ...t, campaign_id: selectedCampaignId, world_id: null });
    setRandomEncounterTables(await RandomEncounterTablesDB.getAll(selectedCampaignId));
    return result;
  }, [selectedCampaignId]);

  const deleteRandomEncounterTable = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await RandomEncounterTablesDB.delete(id);
    setRandomEncounterTables(prev => prev.filter(t => t.id !== id));
  }, [selectedCampaignId]);

  // ---- Module Dependencies ----
  const loadModuleDeps = useCallback(async (campaignId: string) => {
    setModuleDeps(await ModuleDepsDB.getByCampaign(campaignId));
  }, []);

  const upsertModuleDep = useCallback(async (dep: ModuleDependencyInsert & { id?: string }) => {
    await ModuleDepsDB.upsert(dep);
    setModuleDeps(await ModuleDepsDB.getByCampaign(dep.campaign_id));
  }, []);

  const deleteModuleDep = useCallback(async (id: string) => {
    await ModuleDepsDB.delete(id);
    setModuleDeps(prev => prev.filter(d => d.id !== id));
  }, []);

  // ---- Submodule Dependencies ----
  const loadSubmoduleDeps = useCallback(async (moduleId: string) => {
    setSubmoduleDeps(await SubmoduleDepsDB.getByModule(moduleId));
  }, []);

  const upsertSubmoduleDep = useCallback(async (dep: SubmoduleDependencyInsert & { id?: string }) => {
    await SubmoduleDepsDB.upsert(dep);
    // Reload for the module that owns this submodule
    const sub = submodules.find(s => s.id === dep.dependent_id);
    if (sub) setSubmoduleDeps(await SubmoduleDepsDB.getByModule(sub.module_id));
  }, [submodules]);

  const deleteSubmoduleDep = useCallback(async (id: string) => {
    await SubmoduleDepsDB.delete(id);
    setSubmoduleDeps(prev => prev.filter(d => d.id !== id));
  }, []);

  // ---- Monster Statblocks ----
  const upsertMonsterStatblock = useCallback(async (m: Omit<MonsterStatblockInsert, 'campaign_id'> & { id?: string }): Promise<MonsterStatblock> => {
    if (!selectedCampaignId) throw new Error('No campaign selected');
    const sb = await MonsterStatblocksDB.upsert({ ...m, campaign_id: selectedCampaignId });
    setMonsterStatblocks(await MonsterStatblocksDB.getAll(selectedCampaignId));
    return sb;
  }, [selectedCampaignId]);

  const deleteMonsterStatblock = useCallback(async (id: string) => {
    if (!selectedCampaignId) return;
    await MonsterStatblocksDB.delete(id);
    setMonsterStatblocks(prev => prev.filter(m => m.id !== id));
  }, [selectedCampaignId]);

  // Ticks save one after another, so a quick run of them lands in order.
  const spellSaves = useRef(Promise.resolve());
  const setStatblockSpellcasting = useCallback((id: string, spellcasting: Spellcasting | null) => {
    setMonsterStatblocks(prev => prev.map(m => (m.id === id ? { ...m, spellcasting } : m)));
    spellSaves.current = spellSaves.current
      .then(() => MonsterStatblocksDB.setSpellcasting(id, spellcasting))
      .catch(err => toast(errorMessage(err), 'error'));
  }, [toast]);

  return (
    <CampaignContext.Provider value={{
      campaigns, selectedCampaignId, selectedCampaign,
      createCampaign, updateCampaign, deleteCampaign, switchCampaign,
      overview, setOverview,
      sessions, pcs, npcs, globalNPCs, linkedNPCIds,
      locations, globalLocations, linkedLocationIds,
      factions, hooks, ideas, lore, globalLore, linkedLoreIds, modules, relationships,
      loading, error,
      upsertSession: withToast(upsertSession),
      updateSession: withToast(updateSession),
      deleteSession: withUndo(deleteSession, 'sessions', 'Session deleted'),
      upsertPC: withToast(upsertPC),
      updatePC: withToast(updatePC),
      deletePC: withUndo(deletePC, 'player_characters', 'Character deleted'),
      upsertNPC: withToast(upsertNPC),
      setNPCLocation: withToast(setNPCLocation),
      deleteNPC: withUndo(deleteNPC, 'npcs', 'NPC deleted'),
      linkNPCToCampaign: withToast(linkNPCToCampaign),
      unlinkNPCFromCampaign: withToast(unlinkNPCFromCampaign),
      upsertLocation: withToast(upsertLocation),
      deleteLocation: withUndo(deleteLocation, 'locations', 'Location deleted'),
      linkLocationToCampaign: withToast(linkLocationToCampaign),
      unlinkLocationFromCampaign: withToast(unlinkLocationFromCampaign),
      upsertFaction: withToast(upsertFaction),
      deleteFaction: withUndo(deleteFaction, 'factions', 'Faction deleted'),
      upsertHook: withToast(upsertHook),
      deleteHook: withUndo(deleteHook, 'hooks', 'Thread deleted'),
      upsertIdea: withToast(upsertIdea),
      deleteIdea: withUndo(deleteIdea, 'ideas', 'Idea dismissed'),
      promoteIdea: withToast(promoteIdea, 'Promoted to a Thread'),
      upsertLore: withToast(upsertLore),
      deleteLore: withUndo(deleteLore, 'lore_entries', 'Lore deleted'),
      linkLoreToCampaign: withToast(linkLoreToCampaign),
      unlinkLoreFromCampaign: withToast(unlinkLoreFromCampaign),
      upsertModule: withToast(upsertModule),
      deleteModule: withUndo(deleteModule, 'modules', 'Module deleted'),
      upsertRelationship: withToast(upsertRelationship),
      deleteRelationship: withUndo(deleteRelationship, 'character_relationships', 'Relationship removed'),
      submodules, loadSubmodules,
      upsertSubmodule: withToast(upsertSubmodule),
      deleteSubmodule: withUndo(deleteSubmodule, 'submodules', 'Part deleted'),
      scenes, loadScenes,
      upsertScene: withToast(upsertScene),
      deleteScene: withUndo(deleteScene, 'scenes', 'Scene deleted'),
      loadModuleTree,
      moduleSheets, loadModuleSheets,
      upsertModuleSheet: withToast(upsertModuleSheet),
      deleteModuleSheet: withToast(deleteModuleSheet),
      monsterStatblocks,
      upsertMonsterStatblock: withToast(upsertMonsterStatblock),
      setStatblockSpellcasting,
      deleteMonsterStatblock: withUndo(deleteMonsterStatblock, 'monster_statblocks', 'Stat sheet deleted'),
      encounters,
      upsertEncounter: withToast(upsertEncounter),
      deleteEncounter: withUndo(deleteEncounter, 'encounters', 'Encounter deleted'),
      randomEncounterTables,
      upsertRandomEncounterTable: withToast(upsertRandomEncounterTable),
      deleteRandomEncounterTable: withUndo(deleteRandomEncounterTable, 'random_encounter_tables', 'Random encounter table deleted'),
      moduleDeps, loadModuleDeps,
      upsertModuleDep: withToast(upsertModuleDep),
      deleteModuleDep: withToast(deleteModuleDep),
      submoduleDeps, loadSubmoduleDeps,
      upsertSubmoduleDep: withToast(upsertSubmoduleDep),
      deleteSubmoduleDep: withToast(deleteSubmoduleDep),
    }}>
      {children}
    </CampaignContext.Provider>
  );
}

export function useCampaign() {
  const context = useContext(CampaignContext);
  if (!context) throw new Error('useCampaign must be used within CampaignProvider');
  return context;
}

/** The campaign, or null in the world (and in tests that render without one). */
export function useCampaignMaybe(): CampaignContextType | null {
  return useContext(CampaignContext);
}
