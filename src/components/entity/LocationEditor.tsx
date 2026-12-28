// The one place editor, used in the world and in its campaigns.

import { useMemo, useState } from 'react';
import { TitleInput } from '../ui/TitleInput';
import { useConfirm } from '../../context/ConfirmContext';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useDiscardBlankDraft } from '../../hooks/useDiscardBlankDraft';
import { limitFor } from '../../lib/fieldLimits';
import { OriginBand } from '../ui/OriginBand';
import { OverflowMenu } from '../ui/OverflowMenu';
import { ShareToggle } from '../ui/ShareToggle';
import { SaveStatusIndicator } from '../ui/SaveStatusIndicator';
import { SlashField } from '../ui/SlashField';
import { SessionHistory } from '../session/SessionHistory';
import { SessionUpdateBand } from '../session/SessionUpdateBand';
import { useCanonLock } from './useCanonLock';
import { ImageSlot } from '../ui/ImageSlot';
import { pictureBrief } from '../../lib/pictureGeneration';
import { useOutsideValue } from '../../hooks/useOutsideValue';
import { MapPins } from './MapPins';
import { pinsOf } from '../../lib/mapPins';
import { ReadAloudField } from '../ui/ReadAloudBlock';
import { useOptionalSections } from './useOptionalSections';
import { AddSections } from './AddSections';
import { EntityTabs, type EntityTab } from './EntityTabs';
import { LinkList } from './LinkPicker';
import { Button } from '../ui/Button';
import type { EntityCanon, EntityScope } from './types';
import type { Json, Location, NPC } from '../../lib/database.types';
import { Input, Select } from '../ui/Input';

export type LocationFields = Pick<Location,
  'name' | 'region' | 'location_type' | 'parent_id' | 'population' | 'population_notes'
  | 'economy_theme' | 'economy' | 'religion' | 'defenses' | 'key_locations' | 'status' | 'description' | 'history' | 'dm_notes' | 'read_aloud' | 'map_path' | 'map_pins'>;

const toFields = (l: Location): LocationFields => ({
  name: l.name, region: l.region, location_type: l.location_type, parent_id: l.parent_id, population: l.population,
  population_notes: l.population_notes ?? null, economy_theme: l.economy_theme ?? null, economy: l.economy ?? null, religion: l.religion ?? null,
  defenses: l.defenses ?? null, key_locations: l.key_locations ?? null,
  status: l.status, description: l.description, history: l.history, dm_notes: l.dm_notes, read_aloud: l.read_aloud ?? null,
  map_path: l.map_path ?? null, map_pins: l.map_pins ?? [],
});

const LOCATION_TYPES = ['continent', 'city', 'town', 'dungeon', 'faction_hq', 'landmark', 'other'] as const;
const STATUSES = ['active', 'destroyed', 'unknown', 'compromised'] as const;
const formatType = (t: string) => t.replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase()).replace(/\bHq\b/, 'HQ');
const isEmpty = (v: string | null | undefined) => !v?.trim();

/** The place itself and everything inside it, at any depth. */
function insideOf(id: string, all: Pick<Location, 'id' | 'parent_id'>[]): Set<string> {
  const inside = new Set<string>([id]);
  let added = true;
  while (added) {
    added = false;
    for (const l of all) {
      if (l.parent_id && inside.has(l.parent_id) && !inside.has(l.id)) { inside.add(l.id); added = true; }
    }
  }
  return inside;
}

type Optional = 'map' | 'read' | 'history' | 'notes';
const OPTIONAL_LABEL: Record<Optional, string> = { map: 'Map', read: 'Read aloud', history: 'History', notes: 'DM notes' };

type Tab = 'overview' | 'population' | 'economy' | 'religion' | 'defenses' | 'places' | 'npcs';

export function LocationEditor({ location, scope, allLocations, npcs, save, remove, onDeleted, onOpenLocation, onOpenNPC, onPlaceNPC, onAddNPC, canon }: {
  location: Location;
  scope: EntityScope;
  /** Places in the same scope, to pick what this one is within. */
  allLocations: Location[];
  /** NPCs in the same scope, to list who is found here and add to them. */
  npcs: Pick<NPC, 'id' | 'name' | 'role' | 'status' | 'location_id'>[];
  save: (fields: LocationFields) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  onDeleted?: () => void;
  /** Opens another place, from a pin on this one's map or its key locations. */
  onOpenLocation?: (id: string) => void;
  onOpenNPC?: (id: string) => void;
  /** Sets where an NPC is found (null: nowhere). The link is the NPC's own Found at, so both sheets show it. */
  onPlaceNPC?: (npcId: string, locationId: string | null) => Promise<unknown>;
  /** Makes a new NPC who is found here, and opens them. */
  onAddNPC?: () => Promise<unknown>;
  canon?: EntityCanon<LocationFields>;
}) {
  const confirm = useConfirm();
  const [form, setForm] = useState<LocationFields>(() => toFields(location));
  const { locked, unlock } = useCanonLock(canon?.origin);

  const { status, saveNow } = useAutoSave({ data: form, onSave: async data => { await save(data); }, delay: 800 });

  // A place with anything written, or with places inside it, is kept.
  useDiscardBlankDraft(location.id, isEmpty(form.name) && isEmpty(form.region) && isEmpty(form.population) && isEmpty(form.population_notes)
    && isEmpty(form.economy_theme) && isEmpty(form.economy) && isEmpty(form.religion) && isEmpty(form.defenses) && isEmpty(form.key_locations) && isEmpty(form.description)
    && isEmpty(form.history) && isEmpty(form.dm_notes) && isEmpty(form.read_aloud) && !allLocations.some(l => l.parent_id === location.id), remove);

  const sections = useOptionalSections<Optional>({ map: !!form.map_path, read: !isEmpty(form.read_aloud), history: !isEmpty(form.history), notes: !isEmpty(form.dm_notes) });
  const set = <K extends keyof LocationFields>(key: K, val: LocationFields[K]) => setForm(f => ({ ...f, [key]: val }));
  // A picture the assistant put on this record shows here, and isn't saved over.
  useOutsideValue(location.map_path, v => set('map_path', v));

  const inside = useMemo(() => insideOf(location.id, allLocations), [location.id, allLocations]);
  // Putting a place within itself or something inside it would make a loop.
  const parentOptions = allLocations.filter(l => !inside.has(l.id)).sort((a, b) => a.name.localeCompare(b.name));
  // Who is found here, and who is found in the places inside it.
  const { here, inner, npcOptions } = useMemo(() => {
    const placeName = new Map(allLocations.map(l => [l.id, l.name || 'Unnamed']));
    const sorted = [...npcs].sort((a, b) => a.name.localeCompare(b.name));
    const about = (n: typeof npcs[number], where?: string) =>
      [n.role, where, n.status === 'deceased' ? 'deceased' : null].filter(Boolean).join(' · ') || undefined;
    return {
      here: sorted.filter(n => n.location_id === location.id).map(n => ({ id: n.id, detail: about(n) })),
      inner: sorted.filter(n => n.location_id && n.location_id !== location.id && inside.has(n.location_id))
        .map(n => ({ id: n.id, name: n.name || 'Unnamed NPC', detail: about(n, `at ${placeName.get(n.location_id!)}`) })),
      // Says where each is now, since adding them here moves them.
      npcOptions: sorted.map(n => ({
        id: n.id, label: n.name || 'Unnamed NPC',
        detail: about(n, n.location_id && n.location_id !== location.id ? `now at ${placeName.get(n.location_id) ?? 'another place'}` : undefined),
      })),
    };
  }, [npcs, inside, allLocations, location.id]);
  const [placing, setPlacing] = useState(false);
  // One at a time. The page around the editor reports a save that fails.
  const place = async (change: () => Promise<unknown>) => {
    setPlacing(true);
    try { await change(); } catch { /* already reported */ } finally { setPlacing(false); }
  };
  // The places directly inside this one, each an entry of its own.
  const within = useMemo(() => allLocations
    .filter(l => l.parent_id === location.id)
    .sort((a, b) => a.name.localeCompare(b.name)), [allLocations, location.id]);
  // What a pin can mark: the places inside this one first, then the rest.
  const pinPlaces = useMemo(() => allLocations
    .filter(l => l.id !== location.id && l.name)
    .sort((a, b) => Number(b.parent_id === location.id) - Number(a.parent_id === location.id) || a.name.localeCompare(b.name))
    .map(l => ({ id: l.id, label: l.name, detail: l.parent_id === location.id ? 'Inside this place' : l.region ?? undefined })), [allLocations, location.id]);

  const handleDelete = async () => {
    if (await confirm({ title: 'Delete this place?', message: 'Any places within it move to the top level. You can undo this from its toast or Recently deleted.', confirmLabel: 'Delete', danger: true })) {
      await remove(location.id);
      onDeleted?.();
    }
  };

  const [tab, setTab] = useState<Tab>('overview');
  const tabs: EntityTab<Tab>[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'population', label: 'Population', filled: !isEmpty(form.population) || !isEmpty(form.population_notes) },
    { key: 'economy', label: 'Economics', filled: !isEmpty(form.economy_theme) || !isEmpty(form.economy) },
    { key: 'religion', label: 'Religion', filled: !isEmpty(form.religion) },
    { key: 'defenses', label: 'Defenses', filled: !isEmpty(form.defenses) },
    { key: 'places', label: 'Key locations', filled: within.length > 0 || !isEmpty(form.key_locations) },
    { key: 'npcs', label: 'NPCs', filled: here.length + inner.length > 0 },
  ];

  const id = (f: string) => `loc-${f}-${location.id}`;

  return (
    <div className="cm-detail">
      {canon && (
        <OriginBand origin={canon.origin} noun="place" locked={locked} onUnlock={unlock}
          onOpenInCanon={canon.onOpenInCanon} onPublish={() => void saveNow().then(() => canon.onPublish(form))} onDetach={canon.onDetach} />
      )}

      <div className="as-bar">
        <SaveStatusIndicator status={status} onRetry={saveNow} />
        <div className="as-spacer" />
        {scope === 'campaign' && <ShareToggle kind="location" id={location.id} />}
        <OverflowMenu items={[{ label: 'Delete place', danger: true, onClick: handleDelete }]} />
      </div>

      {scope === 'campaign' && <SessionUpdateBand entityType="location" entityId={location.id} />}

      <div className="cm-eyebrow">{scope === 'world' ? 'Location · in canon' : 'Location'}</div>

      <fieldset className="as-fieldset" disabled={locked}>
        <TitleInput value={form.name} onChange={e => set('name', e.target.value)} placeholder="Location name…" maxLength={limitFor('locations', 'name')} aria-label="Name" />
        <input className="as-sub" value={form.region ?? ''} onChange={e => set('region', e.target.value || null)} placeholder="Region…" maxLength={limitFor('locations', 'region')} aria-label="Region" />
      </fieldset>

      <EntityTabs label="Location sheet" tabs={tabs} active={tab} onChange={setTab}>
        {tab === 'overview' && (
          <>
            <fieldset className="as-fieldset" disabled={locked}>
              <div className="as-meta">
                <div className="as-mi">
                  <label className="as-ml" htmlFor={id('type')}>Type</label>
                  <Select look="inline" id={id('type')} value={form.location_type ?? 'landmark'} onChange={e => set('location_type', e.target.value)}>
                    {LOCATION_TYPES.map(t => <option key={t} value={t}>{formatType(t)}</option>)}
                  </Select>
                </div>
                <div className="as-mi">
                  <label className="as-ml" htmlFor={id('within')}>Within</label>
                  <Select look="inline" id={id('within')} value={form.parent_id ?? ''} onChange={e => set('parent_id', e.target.value || null)}>
                    <option value="">— Top level —</option>
                    {parentOptions.map(l => <option key={l.id} value={l.id}>{l.name || 'Unnamed'}</option>)}
                  </Select>
                </div>
                <div className="as-mi">
                  <label className="as-ml" htmlFor={id('status')}>Status</label>
                  <Select look="inline" id={id('status')} value={form.status ?? 'active'} onChange={e => set('status', e.target.value)}>
                    {STATUSES.map(s => <option key={s} value={s}>{formatType(s)}</option>)}
                  </Select>
                </div>
              </div>

              <div className="as-fl">
                <label className="as-ll">Description</label>
                <SlashField value={form.description ?? ''} onChange={v => set('description', v || null)} placeholder="Describe this place…" minHeight="96px" maxLength={limitFor('locations', 'description')} readOnly={locked} />
              </div>
            </fieldset>

            {/* Outside the lock: an imported map's pins still open their places. */}
            {sections.shown('map') && (
              <div className="as-fl">
                <span className="as-ll">Map</span>
                <ImageSlot path={form.map_path} label="Map" shape="wide" disabled={locked}
                  generate={() => pictureBrief({ kind: 'location', record: { ...form, id: location.id } })}
                  onChange={p => setForm(f => ({ ...f, map_path: p, map_pins: p ? f.map_pins : [] }))}
                  frame={(url, viewFull) => (
                    <MapPins url={url} pins={pinsOf(form.map_pins)} onChange={pins => set('map_pins', pins as unknown as Json)} places={pinPlaces}
                      disabled={locked} onOpenPlace={onOpenLocation} onViewFull={viewFull} />
                  )} />
              </div>
            )}

            <fieldset className="as-fieldset" disabled={locked}>
              {sections.shown('read') && (
                <div className="as-fl">
                  <ReadAloudField value={form.read_aloud ?? ''} onChange={v => set('read_aloud', v || null)} maxLength={limitFor('locations', 'read_aloud')} disabled={locked} />
                </div>
              )}

              {sections.shown('history') && (
                <div className="as-fl">
                  <label className="as-ll">History</label>
                  <SlashField value={form.history ?? ''} onChange={v => set('history', v || null)} placeholder="Historical events…" minHeight="96px" maxLength={limitFor('locations', 'history')} readOnly={locked} />
                </div>
              )}

              {sections.shown('notes') && (
                <div className="as-fl">
                  <label className="as-ll">DM notes</label>
                  <SlashField value={form.dm_notes ?? ''} onChange={v => set('dm_notes', v || null)} placeholder="Private DM notes…" minHeight="72px" maxLength={limitFor('locations', 'dm_notes')} readOnly={locked} />
                </div>
              )}

              <AddSections hidden={sections.hidden} labels={OPTIONAL_LABEL} onAdd={sections.add} disabled={locked} />
            </fieldset>

            {scope === 'campaign' && (
              <div className="as-fl">
                <label className="as-ll">Session history</label>
                <SessionHistory entityType="location" entityId={location.id} />
              </div>
            )}
          </>
        )}

        {tab === 'population' && (
          <fieldset className="as-fieldset" disabled={locked}>
            <div className="as-fl">
              <label className="as-ll" htmlFor={id('pop')}>Population</label>
              <Input look="inline" id={id('pop')} value={form.population ?? ''} onChange={e => set('population', e.target.value || null)} placeholder="e.g. ~12,000" maxLength={limitFor('locations', 'population')} />
            </div>
            <div className="as-fl">
              <span className="as-ll">Who lives here</span>
              <SlashField value={form.population_notes ?? ''} onChange={v => set('population_notes', v || null)} placeholder="Peoples, classes, neighborhoods, how they get along…" minHeight="160px" maxLength={limitFor('locations', 'population_notes')} readOnly={locked} />
            </div>
          </fieldset>
        )}

        {tab === 'economy' && (
          <fieldset className="as-fieldset" disabled={locked}>
            <div className="as-fl">
              <label className="as-ll" htmlFor={id('theme')}>Theme</label>
              <Input look="inline" id={id('theme')} value={form.economy_theme ?? ''} onChange={e => set('economy_theme', e.target.value || null)} placeholder="e.g. Mining town, free port, breadbasket" maxLength={limitFor('locations', 'economy_theme')} />
            </div>
            <div className="as-fl">
              <span className="as-ll">Economics</span>
              <SlashField value={form.economy ?? ''} onChange={v => set('economy', v || null)} placeholder="Trade, goods, guilds, who holds the money…" minHeight="160px" maxLength={limitFor('locations', 'economy')} readOnly={locked} />
            </div>
          </fieldset>
        )}

        {tab === 'religion' && (
          <div className="as-fl">
            <span className="as-ll">Religion</span>
            <SlashField value={form.religion ?? ''} onChange={v => set('religion', v || null)} placeholder="Faiths, temples, holy days, who has the priests’ ear…" minHeight="160px" maxLength={limitFor('locations', 'religion')} readOnly={locked} />
          </div>
        )}

        {tab === 'defenses' && (
          <div className="as-fl">
            <span className="as-ll">Defenses</span>
            <SlashField value={form.defenses ?? ''} onChange={v => set('defenses', v || null)} placeholder="Walls, garrison, wards, weak points…" minHeight="160px" maxLength={limitFor('locations', 'defenses')} readOnly={locked} />
          </div>
        )}

        {tab === 'places' && (
          <>
            <div className="as-fl">
              <span className="as-ll">Places within</span>
              {within.length === 0 ? (
                <p className="as-empty-note">No places sit inside this one yet. On another place’s Overview, set Within to this one.</p>
              ) : (
                <div className="cm-chip-list">
                  {within.map(l => (
                    // eslint-disable-next-line no-restricted-syntax -- a chip, styled by .cm-chip
                    <button key={l.id} type="button" className="cm-chip" onClick={() => onOpenLocation?.(l.id)} disabled={!onOpenLocation}>
                      <span className="cm-chip-glyph" aria-hidden>✦</span>{l.name || 'Unnamed'}{' '}
                      {l.location_type && <span className="cm-chip-detail">{formatType(l.location_type)}</span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="as-fl">
              <span className="as-ll">Other key locations</span>
              <SlashField value={form.key_locations ?? ''} onChange={v => set('key_locations', v || null)} placeholder="Spots worth a line but not an entry of their own: a tavern, a well, a back gate…" minHeight="160px" maxLength={limitFor('locations', 'key_locations')} readOnly={locked} />
            </div>
          </>
        )}

        {/* Never locked: who is found here is kept on the NPCs, not on this place. */}
        {tab === 'npcs' && (
          <>
            <div className="as-fl">
              <span className="as-ll">Found here</span>
              <LinkList ids={here.map(n => n.id)} options={npcOptions} glyph="❦" addLabel="+ Add an NPC"
                empty="No one is found here yet." chipDetail={id => here.find(n => n.id === id)?.detail}
                onOpen={onOpenNPC} disabled={!onPlaceNPC || placing}
                onChange={ids => {
                  const added = ids.find(id => !here.some(n => n.id === id));
                  const removed = here.find(n => !ids.includes(n.id))?.id;
                  if (added) void place(() => onPlaceNPC!(added, location.id));
                  else if (removed) void place(() => onPlaceNPC!(removed, null));
                }} />
              {onAddNPC && (
                <div><Button size="xs" variant="secondary" disabled={placing} onClick={() => void place(onAddNPC)}>+ New NPC here</Button></div>
              )}
            </div>
            {inner.length > 0 && (
              <div className="as-fl">
                <span className="as-ll">In the places inside it</span>
                <div className="cm-chip-list">
                  {inner.map(p => (
                    // eslint-disable-next-line no-restricted-syntax -- a chip, styled by .cm-chip
                    <button key={p.id} type="button" className="cm-chip" onClick={() => onOpenNPC?.(p.id)} disabled={!onOpenNPC}>
                      <span className="cm-chip-glyph" aria-hidden>❦</span>{p.name}{' '}
                      {p.detail && <span className="cm-chip-detail">{p.detail}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </EntityTabs>
    </div>
  );
}
