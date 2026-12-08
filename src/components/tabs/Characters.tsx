import { useState, useMemo, useEffect, useCallback } from 'react';
import { firstNamed } from '../../lib/firstNamed';
import { useOpenRecord, useReportRecord } from '../../context/NavigationContext';
import { useCampaign } from '../../context/CampaignContext';
import { useWorld } from '../../context/WorldContext';
import { ListDetail, ListRow, EmptyDetail, Pill, FilterSep } from '../ui/ListDetail';
import { Badge } from '../ui/Badge';
import type { Origin } from '../ui/OriginBand';
import { useStatBlockPanel } from '../../context/StatBlockPanelContext';
import { pushRecent } from '../../lib/recent';
import CharacterWeb from './CharacterWeb';
import { currentRoute } from '../../hooks/useRouteSync';
import { resolveRef } from '../../lib/route';
import { markDraft } from '../../hooks/useDiscardBlankDraft';
import { ImageThumb } from '../ui/ImageThumb';
import { NPCEditor } from '../entity/NPCEditor';
import { FactionEditor } from '../entity/FactionEditor';
import { PCEditor } from '../entity/PCEditor';
import { SheetImportDialog, type SheetImport } from '../entity/SheetImportDialog';
import { npcSheetKind, pcSheetKind } from '../entity/sheetKinds';
import type { NPCSheetImport } from '../entity/NPCEditor';
import { patchFrom, type SheetValues } from '../../lib/characterSheet';
import { mergedStatblock, NPC_GROUP, STATBLOCK_GROUP, type NpcSheet, type NpcSheetValues, type StatSheetValues } from '../../lib/npcSheet';
import { NO_NPC_DETAILS } from '../../lib/npcDetails';
import type { NPC, Faction, PlayerCharacter } from '../../lib/database.types';
import { SrdLibrary } from '../srd/SrdLibrary';
import { useSrdEdition } from '../../hooks/useSrdEdition';
import { srdToNpcSheet, type SrdEdition, type SrdMonster } from '../../lib/srd';

type CastKind = 'pc' | 'npc' | 'faction';
type FilterType = 'all' | CastKind;
type MetFilter = 'all' | 'met' | 'unmet';

interface CastItem {
  id: string;
  kind: CastKind;
  name: string;
  subtitle: string;
  meta?: string;
  glyph: string;
  raw: unknown;
}

const GLYPHS: Record<CastKind, string> = { pc: '◈', npc: '◇', faction: '⬡' };

export default function Characters({ viewMode = 'list', onImportFromWorld, openId, onOpenConsumed }: { viewMode?: string; setViewMode?: (v: string) => void; onImportFromWorld?: () => void; openId?: string | null; onOpenConsumed?: () => void }) {
  return (
    <div style={{ height: '100%', overflow: viewMode === 'list' ? 'hidden' : 'auto' }}>
      {viewMode === 'list' && <CastList onImportFromWorld={onImportFromWorld} openId={openId} onOpenConsumed={onOpenConsumed} />}
      {viewMode === 'web'  && <CharacterWeb openId={openId} onOpenConsumed={onOpenConsumed} />}
    </div>
  );
}

function CastList({ onImportFromWorld, openId, onOpenConsumed }: { onImportFromWorld?: () => void; openId?: string | null; onOpenConsumed?: () => void }) {
  const {
    pcs, npcs, factions,
    upsertPC,
    upsertNPC,
    upsertFaction,
    monsterStatblocks,
    linkedNPCIds,
    selectedCampaignId,
  } = useCampaign();
  const { openStatBlock } = useStatBlockPanel();

  // NPCs linked from world canon (vs. campaign-local) — used to badge their rows.
  const linkedNPCSet = useMemo(() => new Set(linkedNPCIds), [linkedNPCIds]);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterType>('all');
  const [metFilter, setMetFilter] = useState<MetFilter>('all');
  // Starts on the record in the URL, so switching from the web keeps your place.
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const r = currentRoute();
    const ref = r?.scope === 'campaign' && r.tab === 'cast' ? r.recordId : undefined;
    return ref ? resolveRef(ref, [...pcs, ...npcs, ...factions].map(x => x.id)) ?? null : null;
  });
  useReportRecord('cast', selectedId);

  // Open a record requested from outside the tab (e.g. the sidebar "Recent"
  // list), then clear the request so it doesn't re-fire. Syncing selection to an
  // incoming external request is the legitimate case for setState in an effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (openId) { setSelectedId(openId); setFilter('all'); setMetFilter('all'); setSearch(''); onOpenConsumed?.(); }
  }, [openId, onOpenConsumed]);

  // Build unified list
  const all = useMemo<CastItem[]>(() => {
    const factionNames = (ids: string[] | null) =>
      (ids ?? []).map(id => factions.find(f => f.id === id)?.name).filter(Boolean).join(', ');
    const items: CastItem[] = [
      ...pcs.map(pc => ({
        id: pc.id,
        kind: 'pc' as const,
        name: pc.character_name || 'Unnamed',
        subtitle: [pc.race, pc.class].filter(Boolean).join(' '),
        meta: pc.is_active ? undefined : 'inactive',
        glyph: GLYPHS.pc,
        raw: pc,
      })),
      ...npcs.map(npc => ({
        id: npc.id,
        kind: 'npc' as const,
        name: npc.name,
        subtitle: [npc.role, factionNames(npc.faction_ids) || npc.affiliation].filter(Boolean).join(' · '),
        meta: npc.status === 'deceased' ? 'deceased' : undefined,
        glyph: GLYPHS.npc,
        raw: npc,
      })),
      ...factions.map(f => ({
        id: f.id,
        kind: 'faction' as const,
        name: f.name,
        subtitle: f.faction_type ? f.faction_type.charAt(0).toUpperCase() + f.faction_type.slice(1) : '',
        glyph: GLYPHS.faction,
        raw: f,
      })),
    ];

    return items.filter(item => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (item.kind === 'npc' && metFilter !== 'all') {
        const npc = item.raw as NPC;
        if (metFilter === 'met' && !npc.met_by_pcs) return false;
        if (metFilter === 'unmet' && npc.met_by_pcs) return false;
      }
      if (search) {
        const q = search.toLowerCase();
        if (!item.name.toLowerCase().includes(q) && !item.subtitle.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [pcs, npcs, factions, filter, metFilter, search]);

  // Resolve selected item
  const selected = all.find(x => x.id === selectedId) || firstNamed(all, x => x.name) || null;

  const handleSelect = (item: CastItem) => {
    setSelectedId(item.id);
    pushRecent({ kind: item.kind, id: item.id, label: item.name, tab: 'cast' });
  };

  const addFaction = async () => {
    const result = await upsertFaction({ name: '', faction_type: 'other', overview: null, key_figures: null, agenda: null, dm_notes: null });
    markDraft(result.id);
    setSelectedId(result.id);
  };
  const addPC = async () => {
    const result = await upsertPC({ character_name: '', is_active: true, faction_ids: [] });
    markDraft(result.id);
    setSelectedId(result.id);
  };
  // Player characters from sheet PDFs (CastSheetImport, below).
  const [sheetsOpen, setSheetsOpen] = useState<'pc' | 'npc' | null>(null);
  const [importStamp, setImportStamp] = useState(0);
  const addNPC = async () => {
    const result = await upsertNPC({ name: '', status: 'active', met_by_pcs: false, faction_ids: [] });
    markDraft(result.id);
    setSelectedId(result.id);
  };

  // An NPC built on an SRD creature: named after it, with its own copy of the stat sheet.
  const srdEdition = useSrdEdition();
  const sheetImport = useCampaignSheetImport();
  const [srdOpen, setSrdOpen] = useState(false);
  const npcFromSrd = async (m: SrdMonster, ed: SrdEdition) => {
    const statblockId = await sheetImport.copySrd!(m, ed, m.name);
    const npc = await upsertNPC({ name: m.name, status: 'active', met_by_pcs: false, faction_ids: [], statblock_id: statblockId });
    if (filter !== 'all' && filter !== 'npc') setFilter('all');
    setSearch('');
    setSelectedId(npc.id);
  };
  const npcOptions = [
    { label: 'NPC', onClick: addNPC },
    { label: 'NPCs from sheet PDFs…', onClick: () => setSheetsOpen('npc') },
    { label: 'NPC from an SRD creature…', onClick: () => setSrdOpen(true) },
  ];

  const handleAdd = async () => {
    if (filter === 'faction') await addFaction();
    else if (filter === 'pc') await addPC();
    else await addNPC();
  };

  return (
    <>
    <ListDetail
      title="Cast"
      count={all.length}
      search={search}
      onSearchChange={setSearch}
      onAdd={handleAdd}
      addLabel={filter === 'faction' ? '+ Add faction' : filter === 'npc' ? '+ Add NPC' : filter === 'pc' ? '+ Add PC' : '+ Add'}
      addOptions={filter === 'all' ? [
        { label: 'PC', onClick: addPC },
        { label: 'PCs from sheet PDFs…', onClick: () => setSheetsOpen('pc') },
        ...npcOptions,
        { label: 'Faction', onClick: addFaction },
      ] : filter === 'npc' ? npcOptions : undefined}
      onImport={onImportFromWorld && (filter === 'all' || filter === 'npc') ? onImportFromWorld : undefined}
      importLabel="⊕ Import NPC"
      empty={pcs.length + npcs.length + factions.length === 0 ? {
        glyph: '❦', text: 'No one in the cast yet. Add the party’s characters, the NPCs they’ll meet and the factions behind them, or import NPCs from canon.',
        actionLabel: 'Add a player character', onAction: () => void addPC(),
      } : null}
      filters={
        <>
          <Pill active={filter === 'all'} onClick={() => setFilter('all')}>All</Pill>
          <Pill active={filter === 'pc'} onClick={() => setFilter('pc')}>PCs</Pill>
          <Pill active={filter === 'npc'} onClick={() => setFilter('npc')}>NPCs</Pill>
          <Pill active={filter === 'faction'} onClick={() => setFilter('faction')}>Factions</Pill>
          {(filter === 'all' || filter === 'npc') && (
            <>
              <FilterSep />
              <Pill subtle active={metFilter === 'met'} onClick={() => setMetFilter(metFilter === 'met' ? 'all' : 'met')}>Met</Pill>
              <Pill subtle active={metFilter === 'unmet'} onClick={() => setMetFilter(metFilter === 'unmet' ? 'all' : 'unmet')}>Unmet</Pill>
            </>
          )}
        </>
      }
      list={
        all.length === 0 ? (
          <div className="cm-empty is-inline">No one matches.</div>
        ) : (
          all.map(item => (
            <ListRow
                key={item.id}
                active={selected?.id === item.id}
                onClick={() => handleSelect(item)}
                glyph={item.glyph}
                thumb={item.kind !== 'faction' && (item.raw as NPC | PlayerCharacter).portrait_path
                  ? <ImageThumb path={(item.raw as NPC | PlayerCharacter).portrait_path} glyph={item.glyph} /> : undefined}
                title={item.name}
                subtitle={item.subtitle}
                meta={item.meta}
                badges={
                  item.kind === 'npc' ? (
                    <>
                      {linkedNPCSet.has(item.id) && <Badge color="gold" size="xs">imported</Badge>}
                      {(item.raw as NPC).met_by_pcs && <Badge color="green">Met</Badge>}
                    </>
                  ) : undefined
                }
              />
          ))
        )
      }
      detail={
        selected ? (
          <CastDetail
            key={`${selectedCampaignId}:${selected.id}:${importStamp}`}
            item={selected}
            factions={factions}
            statblocks={monsterStatblocks}
            openStatBlock={openStatBlock}
            onSelect={setSelectedId}
            onDeselect={() => setSelectedId(null)}
          />
        ) : (
          <EmptyDetail noun="character" />
        )
      }
    />
    <CastSheetImport
      kind={sheetsOpen}
      onClose={() => setSheetsOpen(null)}
      // An open editor holds its own copy of the PC; remount it on what was just saved.
      onImported={id => { setImportStamp(n => n + 1); if (id) { setFilter('all'); setSelectedId(id); } }}
    />
    <SrdLibrary kind="monsters" open={srdOpen} onClose={() => setSrdOpen(false)} edition={srdEdition}
      addLabel="Make an NPC" note={name => `A new NPC called ${name}, with a ${name} stat sheet of its own. Rename them and change the sheet as you like.`}
      onAdd={npcFromSrd} />
    </>
  );
}

/** Player characters from sheet PDFs: each updates the PC it was matched to, or makes a new one. */
function CastSheetImport({ kind, onClose, onImported }: { kind: 'pc' | 'npc' | null; onClose: () => void; onImported: (firstId: string | null) => void }) {
  const { pcs, upsertPC, updatePC, npcs, upsertNPC } = useCampaign();
  const sheetImport = useCampaignSheetImport();
  const fileName = (file: string) => file.replace(/\.pdf$/i, '');

  const pcKind = useMemo(() => pcSheetKind(id => pcs.find(p => p.id === id)), [pcs]);
  const npcKind = useMemo(() => npcSheetKind(id => npcs.find(n => n.id === id), sheetImport.statblockById), [npcs, sheetImport.statblockById]);

  const importPCs = async (imports: SheetImport<SheetValues>[]) => {
    let first: string | null = null;
    for (const imp of imports) {
      const patch = patchFrom(imp.changes);
      if (imp.targetId) {
        await updatePC(imp.targetId, patch);
        first ??= imp.targetId;
      } else {
        const pc = await upsertPC({ is_active: true, faction_ids: [], ...patch, character_name: patch.character_name || fileName(imp.file) });
        first ??= pc.id;
      }
    }
    onImported(first);
  };

  const importNPCs = async (imports: SheetImport<NpcSheet>[]) => {
    let first: string | null = null;
    for (const imp of imports) {
      const npcPatch = patchFrom<NpcSheetValues>(imp.changes, NPC_GROUP);
      const sbPatch = patchFrom<StatSheetValues>(imp.changes, STATBLOCK_GROUP);
      const existing = imp.targetId ? npcs.find(n => n.id === imp.targetId) : undefined;
      const name = npcPatch.name || existing?.name || fileName(imp.file);
      const statblockId = Object.keys(sbPatch).length
        ? await sheetImport.saveStatblock(sbPatch, existing?.statblock_id ?? null, name)
        : existing?.statblock_id ?? null;
      if (existing) {
        const { id, user_id: _u, created_at: _c, updated_at: _m, ...rest } = existing;
        await upsertNPC({ ...rest, ...npcPatch, id, statblock_id: statblockId });
        first ??= id;
      } else {
        const npc = await upsertNPC({ status: 'active', met_by_pcs: false, faction_ids: [], ...npcPatch, name, statblock_id: statblockId });
        first ??= npc.id;
      }
    }
    onImported(first);
  };

  if (kind === 'npc') {
    return <SheetImportDialog isOpen onClose={onClose} kind={npcKind} targets={npcs.map(n => ({ id: n.id, name: n.name }))} onApply={importNPCs} />;
  }
  return <SheetImportDialog isOpen={kind === 'pc'} onClose={onClose} kind={pcKind} targets={pcs.map(p => ({ id: p.id, name: p.character_name }))} onApply={importPCs} />;
}

/** Saving an imported NPC's stat sheet in this campaign: the ticked changes on top of what it has. */
function useCampaignSheetImport(): NPCSheetImport {
  const { monsterStatblocks, upsertMonsterStatblock } = useCampaign();
  const copySrd = useCallback(async (m: SrdMonster, edition: SrdEdition, npcName: string) =>
    (await upsertMonsterStatblock({ ...srdToNpcSheet(m, edition, npcName, monsterStatblocks), sort_order: monsterStatblocks.length })).id,
  [monsterStatblocks, upsertMonsterStatblock]);
  const statblockById = useCallback((id: string) => monsterStatblocks.find(m => m.id === id), [monsterStatblocks]);
  const saveStatblock = useCallback(async (patch: StatSheetValues, existingId: string | null, npcName: string) => {
    const existing = existingId ? monsterStatblocks.find(m => m.id === existingId) : undefined;
    const saved = await upsertMonsterStatblock({
      ...mergedStatblock(existing, patch, npcName),
      world_id: existing?.world_id ?? null,
      sort_order: existing?.sort_order ?? 0,
      ...(existing ? { id: existing.id } : {}),
    });
    return saved.id;
  }, [monsterStatblocks, upsertMonsterStatblock]);
  return useMemo(() => ({ statblockById, saveStatblock, copySrd }), [statblockById, saveStatblock, copySrd]);
}

/* ── Cast Detail Panel ── */

interface CastDetailProps {
  item: CastItem;
  factions: Faction[];
  statblocks: { id: string; name: string }[];
  openStatBlock: (id: string) => void;
  onSelect: (id: string) => void;
  onDeselect: () => void;
}

function CastDetail({ item, factions, statblocks, openStatBlock, onSelect, onDeselect }: CastDetailProps) {
  if (item.kind === 'pc') return (
    <CampaignPC pc={item.raw as PlayerCharacter} factions={factions} statblocks={statblocks} onSelect={onSelect} onDeselect={onDeselect} />
  );
  if (item.kind === 'npc') return (
    <CampaignNPC npc={item.raw as NPC} factions={factions} statblocks={statblocks} openStatBlock={openStatBlock} onDeselect={onDeselect} />
  );
  return <CampaignFaction faction={item.raw as Faction} onSelect={onSelect} onDeselect={onDeselect} />;
}

/* ── NPCs and factions: the shared editors, saving to this campaign ── */

function CampaignNPC({ npc, factions, statblocks, openStatBlock, onDeselect }: {
  npc: NPC;
  factions: Faction[];
  statblocks: { id: string; name: string }[];
  openStatBlock: (id: string) => void;
  onDeselect: () => void;
}) {
  const { locations, upsertNPC, deleteNPC, linkedNPCIds, linkNPCToCampaign, unlinkNPCFromCampaign } = useCampaign();
  const { activeWorldId, backToWorld, setWorldTab, setSelected: setWorldSelected } = useWorld();
  const openRecord = useOpenRecord();
  // Imported (linked from world canon) vs. local (this campaign only). Drives the
  // provenance band AND the save scope: editing an imported NPC must write to
  // the canon row ('global'), not accidentally re-scope it to this campaign.
  const origin: Origin = linkedNPCIds.includes(npc.id) ? 'imported' : 'local';
  type Insert = Parameters<typeof upsertNPC>[0];
  const sheetImport = useCampaignSheetImport();

  return (
    <NPCEditor
      npc={npc}
      scope="campaign"
      factions={factions}
      locations={locations}
      statblocks={statblocks}
      onOpenLocation={id => openRecord('locations', id)}
      save={fields => upsertNPC({ id: npc.id, ...fields } as Insert, origin === 'imported' ? 'global' : 'campaign')}
      remove={deleteNPC}
      onDeleted={onDeselect}
      onOpenStatBlock={openStatBlock}
      sheetImport={sheetImport}
      canon={{
        origin,
        onOpenInCanon: () => { setWorldSelected('npcs', npc.id); setWorldTab('npcs'); backToWorld(); },
        // Publish promotes it into canon, then keeps it visible here.
        onPublish: async fields => {
          // The party's history with them stays with this campaign, not the world.
          const details = { met_by_pcs: fields.met_by_pcs, disposition: fields.disposition };
          await upsertNPC({ id: npc.id, ...fields, ...NO_NPC_DETAILS, world_id: activeWorldId || npc.world_id || null } as Insert, 'global');
          await linkNPCToCampaign(npc.id, details);
        },
        onDetach: async () => { await unlinkNPCFromCampaign(npc.id); onDeselect(); },
      }}
    />
  );
}

function CampaignPC({ pc, factions, statblocks, onSelect, onDeselect }: {
  pc: PlayerCharacter;
  factions: Faction[];
  statblocks: { id: string; name: string }[];
  onSelect: (id: string) => void;
  onDeselect: () => void;
}) {
  const { npcs, upsertPC, deletePC, selectedCampaign } = useCampaign();
  return (
    <PCEditor
      levelling={selectedCampaign?.levelling ?? null}
      pc={pc}
      factions={factions}
      npcs={npcs}
      statblocks={statblocks}
      save={fields => upsertPC({ id: pc.id, ...fields } as Parameters<typeof upsertPC>[0])}
      remove={deletePC}
      onDeleted={onDeselect}
      onOpenNPC={onSelect}
    />
  );
}

function CampaignFaction({ faction, onSelect, onDeselect }: { faction: Faction; onSelect: (id: string) => void; onDeselect: () => void }) {
  const { npcs, upsertFaction, deleteFaction } = useCampaign();
  return (
    <FactionEditor
      faction={faction}
      scope="campaign"
      npcs={npcs}
      save={fields => upsertFaction({ id: faction.id, ...fields } as Parameters<typeof upsertFaction>[0])}
      remove={deleteFaction}
      onDeleted={onDeselect}
      onOpenNPC={onSelect}
    />
  );
}

