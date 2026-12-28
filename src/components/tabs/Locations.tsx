import { useState, useMemo, useEffect } from 'react';
import { firstNamed } from '../../lib/firstNamed';
import { useOpenRecord, useReportRecord } from '../../context/NavigationContext';
import { useCampaign } from '../../context/CampaignContext';
import { useWorld } from '../../context/WorldContext';
import { useConfirm } from '../../context/ConfirmContext';
import { ListDetail, EmptyDetail } from '../ui/ListDetail';
import type { Origin } from '../ui/OriginBand';
import { pushRecent } from '../../lib/recent';
import { markDraft } from '../../hooks/useDiscardBlankDraft';
import type { Location } from '../../lib/database.types';
import { LocationEditor, type LocationFields } from '../entity/LocationEditor';
import { onTreeRowKey } from '../../lib/activate';

// Type → tree glyph (mirrors the prototype's locTypeGlyph, mapped to this app's types).
const LOC_GLYPH: Record<string, string> = {
  continent: '⛰', city: '⌖', town: '⌂', dungeon: '⌗', faction_hq: '◈', landmark: '✦', other: '✦',
};
const glyphFor = (t: string | null) => LOC_GLYPH[t ?? 'other'] ?? '✦';

function formatType(t: string | null) {
  if (!t) return '';
  return t.replace('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
}

export default function Locations({ openId, onOpenConsumed, onImportFromWorld }: { openId?: string | null; onOpenConsumed?: () => void; onImportFromWorld?: () => void } = {}) {
  const {
    locations, linkedLocationIds, npcs, linkedNPCIds, upsertNPC, setNPCLocation,
    upsertLocation, deleteLocation, linkLocationToCampaign, unlinkLocationFromCampaign,
  } = useCampaign();
  const { activeWorldId, backToWorld, setWorldTab, setSelected: setWorldSelected } = useWorld();

  const openRecord = useOpenRecord();
  const confirm = useConfirm();

  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useReportRecord('locations', selectedId);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // Open a record requested from outside the tab (e.g. the sidebar "Recent"
  // list), then clear the request so it doesn't re-fire. Syncing selection to an
  // incoming external request is the legitimate case for setState in an effect.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (openId) { setSelectedId(openId); onOpenConsumed?.(); }
  }, [openId, onOpenConsumed]);

  const linkedSet = useMemo(() => new Set(linkedLocationIds), [linkedLocationIds]);
  const originOf = (id: string): Origin => (linkedSet.has(id) ? 'imported' : 'local');

  const byId = useMemo(() => new Map(locations.map(l => [l.id, l])), [locations]);
  const childrenOf = useMemo(() => {
    const m = new Map<string | null, Location[]>();
    for (const l of locations) {
      // Treat a parent that isn't in this campaign's set as a root.
      const pid = l.parent_id && byId.has(l.parent_id) ? l.parent_id : null;
      const arr = m.get(pid) ?? [];
      arr.push(l);
      m.set(pid, arr);
    }
    for (const arr of m.values()) arr.sort((a, b) => a.name.localeCompare(b.name));
    return m;
  }, [locations, byId]);

  // Search → set of ids to show (matches plus their ancestors so the tree stays connected).
  const visible = useMemo(() => {
    if (!search) return null; // null = show everything
    const q = search.toLowerCase();
    const match = (l: Location) =>
      l.name.toLowerCase().includes(q) ||
      (l.region ?? '').toLowerCase().includes(q) ||
      (l.location_type ?? '').toLowerCase().includes(q);
    const show = new Set<string>();
    for (const l of locations) {
      if (!match(l)) continue;
      let cur: Location | undefined = l;
      while (cur && !show.has(cur.id)) {
        show.add(cur.id);
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
      }
    }
    return show;
  }, [search, locations, byId]);

  const roots = childrenOf.get(null) ?? [];
  const selected = selectedId ? byId.get(selectedId) ?? null : (firstNamed(roots, l => l.name) ?? null);

  const totalShown = visible ? visible.size : locations.length;

  const handleSelect = (loc: Location) => {
    setSelectedId(loc.id);
    pushRecent({ kind: 'location', id: loc.id, label: loc.name, tab: 'locations' });
  };

  const handleAdd = async () => {
    const parentId = selected ? selected.id : null;
    const result = await upsertLocation({
      name: '', location_type: 'landmark', region: null, parent_id: parentId,
      description: null, dm_notes: null, history: null, population: null, status: null, world_id: null,
    });
    if (result) { markDraft(result.id); setSelectedId(result.id); }
  };

  // Publishing promotes the place into canon, then keeps it visible here.
  const publish = async (loc: Location, fields: LocationFields) => {
    await upsertLocation({ id: loc.id, ...fields, world_id: activeWorldId || loc.world_id || null } as Parameters<typeof upsertLocation>[0], 'global');
    await linkLocationToCampaign(loc.id);
  };

  // A canon NPC has one place, shared by every campaign, so moving them asks first.
  const placeNPC = async (npcId: string, locationId: string | null) => {
    if (linkedNPCIds.includes(npcId)) {
      const name = npcs.find(n => n.id === npcId)?.name || 'This NPC';
      const hidden = locationId && originOf(locationId) === 'local' ? ' This place is only in this campaign, so the others won’t be able to open it.' : '';
      const ok = await confirm({
        title: locationId ? `Move ${name} here?` : `Remove ${name} from here?`,
        message: `${name} is world canon, so this changes where they’re found in the world and every campaign that uses them.${hidden}`,
        confirmLabel: locationId ? 'Move' : 'Remove',
      });
      if (!ok) return;
    }
    await setNPCLocation(npcId, locationId);
  };

  const addNPCAt = async (locationId: string) => {
    const npc = await upsertNPC({ name: '', status: 'active', met_by_pcs: false, faction_ids: [], location_id: locationId });
    markDraft(npc.id);
    openRecord('cast', npc.id);
  };

  const openInCanon = (id: string) => {
    setWorldTab('locations');
    setWorldSelected('locations', id);
    backToWorld();
  };

  const toggle = (id: string) =>
    setCollapsed(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });

  const renderNode = (loc: Location, depth: number): React.ReactNode => {
    if (visible && !visible.has(loc.id)) return null;
    const kids = (childrenOf.get(loc.id) ?? []).filter(k => !visible || visible.has(k.id));
    const isOpen = !collapsed.has(loc.id);
    const origin = originOf(loc.id);
    return (
      <div key={loc.id}>
        <div
          className={`cm-tree-node ${selected?.id === loc.id ? 'is-active' : ''}`}
          style={{ paddingLeft: 8 + depth * 18 }}
          role="button"
          tabIndex={0}
          aria-expanded={kids.length ? isOpen : undefined}
          onClick={() => handleSelect(loc)}
          onKeyDown={onTreeRowKey(() => handleSelect(loc), kids.length ? isOpen : undefined, () => toggle(loc.id))}
        >
          {kids.length ? (
            <button
              type="button"
              tabIndex={-1}
              aria-label={isOpen ? 'Collapse' : 'Expand'}
              // eslint-disable-next-line no-restricted-syntax -- tree caret; out of the tab order, the row handles Right / Left
              className="cm-tree-caret is-btn"
              onClick={e => { e.stopPropagation(); toggle(loc.id); }}
            >
              {isOpen ? '▾' : '▸'}
            </button>
          ) : (
            <span className="cm-tree-caret" />
          )}
          <span className="cm-tree-glyph" style={{ color: origin === 'imported' ? 'var(--gold)' : 'var(--orange)' }}>
            {glyphFor(loc.location_type)}
          </span>
          <span className="cm-tree-name" title={loc.name || undefined}>{loc.name || 'Unnamed Location'}</span>
          <span className="cm-tree-type" title={formatType(loc.location_type)}>{formatType(loc.location_type)}</span>
        </div>
        {isOpen && kids.map(k => renderNode(k, depth + 1))}
      </div>
    );
  };

  return (
    <ListDetail
      title="Locations"
      count={totalShown}
      search={search}
      onSearchChange={setSearch}
      onAdd={handleAdd}
      addLabel="+ Add location"
      onImport={onImportFromWorld}
      importLabel="⊕ Import location"
      empty={locations.length === 0 ? {
        glyph: '✦', text: 'No places yet. Add the towns, dungeons and wilds the party will travel, or import them from canon.',
        actionLabel: 'Add a place', onAction: () => void handleAdd(),
      } : null}
      list={
        <>

          {visible && visible.size === 0 ? (
            <div className="cm-empty is-inline">No places match.</div>
          ) : (
            <>
              <div className="cm-tree">{roots.map(r => renderNode(r, 0))}</div>
              <div className="cm-tree-legend">
                <span className="cm-tree-legend-dot is-gold" /> imported canon
                <span className="cm-tree-legend-dot is-orange" style={{ marginLeft: 12 }} /> only this table
              </div>
            </>
          )}
        </>
      }
      detail={
        selected ? (
          <LocationEditor
            key={selected.id}
            location={selected}
            scope="campaign"
            allLocations={locations}
            npcs={npcs}
            save={fields => upsertLocation({ id: selected.id, ...fields, world_id: selected.world_id } as Parameters<typeof upsertLocation>[0],
              originOf(selected.id) === 'imported' ? 'global' : 'campaign')}
            remove={deleteLocation}
            onDeleted={() => setSelectedId(null)}
            onOpenLocation={setSelectedId}
            onOpenNPC={id => openRecord('cast', id)}
            onPlaceNPC={placeNPC}
            onAddNPC={() => addNPCAt(selected.id)}
            canon={{
              origin: originOf(selected.id),
              onOpenInCanon: () => openInCanon(selected.id),
              onPublish: fields => publish(selected, fields),
              onDetach: async () => { await unlinkLocationFromCampaign(selected.id); setSelectedId(null); },
            }}
          />
        ) : (
          <EmptyDetail noun="place" />
        )
      }
    />
  );
}
