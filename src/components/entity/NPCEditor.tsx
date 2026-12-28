// The one NPC editor, used in the world and in its campaigns. The page around
// it says where the NPC lives and how to save it; in a campaign it also shows
// where the NPC came from (canon or this table) and what sessions did with it.

import { useMemo, useState } from 'react';
import { TitleInput } from '../ui/TitleInput';
import { useConfirm } from '../../context/ConfirmContext';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useDiscardBlankDraft } from '../../hooks/useDiscardBlankDraft';
import { limitFor, maxFor, minFor } from '../../lib/fieldLimits';
import { OriginBand } from '../ui/OriginBand';
import { OverflowMenu } from '../ui/OverflowMenu';
import { ShareToggle } from '../ui/ShareToggle';
import { SaveStatusIndicator } from '../ui/SaveStatusIndicator';
import { SlashField } from '../ui/SlashField';
import { FactionPillSelector } from '../ui/FactionPillSelector';
import { SearchableSelect } from '../ui/SearchableSelect';
import { Button } from '../ui/Button';
import { SessionHistory } from '../session/SessionHistory';
import { SessionUpdateBand } from '../session/SessionUpdateBand';
import { useCanonLock } from './useCanonLock';
import { ImageSlot } from '../ui/ImageSlot';
import { pictureBrief } from '../../lib/pictureGeneration';
import { useOutsideValue } from '../../hooks/useOutsideValue';
import { useOptionalSections } from './useOptionalSections';
import { AddSections } from './AddSections';
import { EntityTabs, type EntityTab } from './EntityTabs';
import { StatBlockBody } from '../tabs/CreatureStatblocks';
import { isStatBlockEmpty } from '../../lib/statblocks';
import type { EntityCanon, EntityScope } from './types';
import type { Faction, Location, NPC } from '../../lib/database.types';
import { SingleLink, WasText } from './LinkPicker';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Input } from '../ui/Input';
import { SheetImportDialog } from './SheetImportDialog';
import { npcSheetKind } from './sheetKinds';
import { patchFrom } from '../../lib/characterSheet';
import { NPC_GROUP, STATBLOCK_GROUP, type NpcSheetValues, type StatSheetValues } from '../../lib/npcSheet';
import type { MonsterStatblock } from '../../lib/database.types';
import { SrdLibrary } from '../srd/SrdLibrary';
import { useSrdEdition } from '../../hooks/useSrdEdition';
import type { SrdEdition, SrdMonster } from '../../lib/srd';

/** What the editor writes back: every field it shows. */
export type NPCFields = Pick<NPC,
  'name' | 'role' | 'affiliation' | 'status' | 'disposition' | 'description' | 'hooks_motivations'
  | 'personality' | 'ideals' | 'flaws' | 'roleplay_notes' | 'dm_notes' | 'location' | 'location_id' | 'first_session' | 'met_by_pcs' | 'faction_ids' | 'statblock_id' | 'portrait_path'>;

const toFields = (npc: NPC): NPCFields => ({
  name: npc.name,
  role: npc.role,
  affiliation: npc.affiliation,
  status: npc.status,
  disposition: npc.disposition,
  description: npc.description,
  hooks_motivations: npc.hooks_motivations,
  personality: npc.personality ?? null,
  ideals: npc.ideals ?? null,
  flaws: npc.flaws ?? null,
  roleplay_notes: npc.roleplay_notes ?? null,
  dm_notes: npc.dm_notes,
  location: npc.location,
  location_id: npc.location_id ?? null,
  first_session: npc.first_session,
  met_by_pcs: npc.met_by_pcs,
  faction_ids: npc.faction_ids ?? [],
  statblock_id: npc.statblock_id,
  portrait_path: npc.portrait_path ?? null,
});

// ── Voice, kept in this browser by NPC id ────────────────────────────────────
interface VoiceData { accent?: string; patterns?: string; phrase?: string; tics?: string }
const VOICE_KEY = (id: string) => `npc-voice-${id}`;
function loadVoice(id: string): VoiceData { try { return JSON.parse(localStorage.getItem(VOICE_KEY(id)) ?? '{}'); } catch { return {}; } }
function saveVoice(id: string, v: VoiceData) { try { localStorage.setItem(VOICE_KEY(id), JSON.stringify(v)); } catch { /* storage full or blocked */ } }

const isEmpty = (v: string | null | undefined) => !v?.trim();

type Optional = 'hooks' | 'notes';
const OPTIONAL_LABEL: Record<Optional, string> = { hooks: 'Hooks & motivations', notes: 'DM notes' };

type Tab = 'overview' | 'personality' | 'ideals' | 'flaws' | 'roleplay' | 'statblock';
/** The tabs that are one piece of writing each. */
const PROSE_TABS = {
  personality: { label: 'Personality', placeholder: 'How do they come across? Temperament, habits, what they’re like to deal with…' },
  ideals: { label: 'Ideals', placeholder: 'What do they believe in? What would they stand up for?' },
  flaws: { label: 'Flaws', placeholder: 'What trips them up? Vices, fears, blind spots…' },
} as const;

/** What importing a character sheet onto an NPC needs: its stat sheets, and a way to save one. */
export interface NPCSheetImport {
  statblockById: (id: string) => MonsterStatblock | undefined;
  /** Saves the ticked changes onto the NPC's stat sheet (or a new one) and returns its id. */
  saveStatblock: (patch: StatSheetValues, existingId: string | null, npcName: string) => Promise<string>;
  /** Copies an SRD creature in as the NPC's own stat sheet and returns its id. */
  copySrd?: (m: SrdMonster, edition: SrdEdition, npcName: string) => Promise<string>;
}

export function NPCEditor({ npc, scope, factions, locations, statblocks, save, remove, onDeleted, onOpenStatBlock, onOpenLocation, canon, usedIn, onOpenCampaign, sheetImport }: {
  npc: NPC;
  scope: EntityScope;
  /** Factions it can belong to, in the same scope. */
  factions: Faction[];
  /** Places it can be found at, in the same scope. */
  locations: Pick<Location, 'id' | 'name' | 'region'>[];
  statblocks: { id: string; name: string }[];
  save: (fields: NPCFields) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  onDeleted?: () => void;
  onOpenStatBlock?: (id: string) => void;
  onOpenLocation?: (id: string) => void;
  canon?: EntityCanon<NPCFields>;
  /** In the world: the campaigns that have imported it (null while loading). */
  usedIn?: { id: string; name: string }[] | null;
  onOpenCampaign?: (id: string) => void;
  /** Offers "Import from a sheet PDF…" when given. */
  sheetImport?: NPCSheetImport;
}) {
  const confirm = useConfirm();
  const [form, setForm] = useState<NPCFields>(() => toFields(npc));
  const { locked, unlock } = useCanonLock(canon?.origin);
  const edition = useSrdEdition();
  const [srdOpen, setSrdOpen] = useState(false);

  const { status, saveNow } = useAutoSave({ data: form, onSave: async data => { await save(data); }, delay: 800 });

  const [voice, setVoice] = useState<VoiceData>(() => loadVoice(npc.id));
  const setVoiceField = (field: keyof VoiceData, val: string) => {
    const next = { ...voice, [field]: val || undefined };
    setVoice(next);
    saveVoice(npc.id, next);
  };

  useDiscardBlankDraft(npc.id, isEmpty(form.name) && isEmpty(form.role) && isEmpty(form.affiliation) && isEmpty(form.description)
    && isEmpty(form.personality) && isEmpty(form.ideals) && isEmpty(form.flaws) && isEmpty(form.roleplay_notes)
    && isEmpty(form.hooks_motivations) && isEmpty(form.dm_notes) && isEmpty(form.location) && isEmpty(form.disposition), remove);

  const sections = useOptionalSections<Optional>({
    hooks: !isEmpty(form.hooks_motivations),
    notes: !isEmpty(form.dm_notes),
  });

  const [tab, setTab] = useState<Tab>('overview');
  const tabs: EntityTab<Tab>[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'personality', label: 'Personality', filled: !isEmpty(form.personality) },
    { key: 'ideals', label: 'Ideals', filled: !isEmpty(form.ideals) },
    { key: 'flaws', label: 'Flaws', filled: !isEmpty(form.flaws) },
    { key: 'roleplay', label: 'Roleplay notes', filled: !isEmpty(form.roleplay_notes) || Object.values(voice).some(v => !isEmpty(v)) },
    { key: 'statblock', label: 'Stat sheet', filled: !!form.statblock_id },
  ];
  const sheet = form.statblock_id ? sheetImport?.statblockById(form.statblock_id) : undefined;

  const set = <K extends keyof NPCFields>(key: K, val: NPCFields[K]) => setForm(f => ({ ...f, [key]: val }));
  // A picture the assistant put on this record shows here, and isn't saved over.
  useOutsideValue(npc.portrait_path, v => set('portrait_path', v));

  // A character sheet (or a creature's stat block) onto this NPC and its stat sheet.
  const [sheetOpen, setSheetOpen] = useState(false);
  const sheetKind = useMemo(() => sheetImport && npcSheetKind(
    () => ({ ...npc, ...form }),
    id => sheetImport.statblockById(id),
  ), [sheetImport, npc, form]);
  const importSheet = async (changes: Parameters<typeof patchFrom>[0]) => {
    if (!sheetImport) return;
    const npcPatch = patchFrom<NpcSheetValues>(changes, NPC_GROUP);
    const sbPatch = patchFrom<StatSheetValues>(changes, STATBLOCK_GROUP);
    const statblockId = Object.keys(sbPatch).length
      ? await sheetImport.saveStatblock(sbPatch, form.statblock_id, npcPatch.name ?? form.name)
      : form.statblock_id;
    setForm(f => ({ ...f, ...npcPatch, statblock_id: statblockId }));
  };

  // An SRD creature as this NPC's stat sheet: a copy of its own, to change and tick off.
  const copySrd = sheetImport?.copySrd;
  const currentSheet = form.statblock_id ? statblocks.find(s => s.id === form.statblock_id) : undefined;
  const srdNote = (name: string) => {
    const as = form.name.trim() ? `${form.name.trim()}’s` : `a ${name}`;
    return currentSheet
      ? `Copies ${name} in as ${as} stat sheet, in place of ${currentSheet.name || 'the one linked now'} (which stays in your stat sheets).`
      : `Copies ${name} into your stat sheets as ${as} stat sheet.`;
  };

  const handleDelete = async () => {
    const message = canon?.origin === 'imported'
      ? 'This is world canon: deleting it removes it from the world and every campaign. To drop it from this campaign only, detach it instead.'
      : 'You can undo this from its toast or Recently deleted.';
    if (await confirm({ title: 'Delete this NPC?', message, confirmLabel: 'Delete', danger: true })) {
      await remove(npc.id);
      onDeleted?.();
    }
  };

  return (
    <div className="cm-detail">
      {canon && (
        <OriginBand origin={canon.origin} noun="NPC" locked={locked} onUnlock={unlock}
          onOpenInCanon={canon.onOpenInCanon} onPublish={() => void saveNow().then(() => canon.onPublish(form))} onDetach={canon.onDetach} />
      )}

      <div className="as-bar">
        <SaveStatusIndicator status={status} onRetry={saveNow} />
        <div className="as-spacer" />
        {scope === 'campaign' && <ShareToggle kind="npc" id={npc.id} />}
        <OverflowMenu items={[
          ...(sheetKind && !locked ? [{ label: 'Import from a sheet PDF…', onClick: () => setSheetOpen(true) }] : []),
          { label: 'Delete NPC', danger: true, onClick: handleDelete },
        ]} />
      </div>
      {sheetKind && (
        <SheetImportDialog
          isOpen={sheetOpen}
          onClose={() => setSheetOpen(false)}
          kind={sheetKind}
          targets={[]}
          target={{ id: npc.id, name: form.name }}
          onApply={async ([imp]) => { if (imp) await importSheet(imp.changes); }}
        />
      )}

      {scope === 'campaign' && <SessionUpdateBand entityType="npc" entityId={npc.id} />}

      <div className="ent-head">
        <div className="ent-head-text">
          <div className="cm-eyebrow">{scope === 'world' ? 'NPC · in canon' : 'NPC'}</div>
          <fieldset className="as-fieldset" disabled={locked}>
            <TitleInput value={form.name} onChange={e => set('name', e.target.value)} placeholder="Character name…" maxLength={limitFor('npcs', 'name')} aria-label="Name" />
            <input className="as-sub" value={form.role ?? ''} onChange={e => set('role', e.target.value || null)} placeholder="Role or title…" maxLength={limitFor('npcs', 'role')} aria-label="Role" />
          </fieldset>
        </div>
        <ImageSlot path={form.portrait_path} onChange={p => set('portrait_path', p)} label="Portrait" disabled={locked}
          generate={() => pictureBrief({ kind: 'npc', record: { ...form, id: npc.id } })} />
      </div>

      <EntityTabs label="NPC sheet" tabs={tabs} active={tab} onChange={setTab}>
        {tab === 'overview' && (
          <>
            <fieldset className="as-fieldset" disabled={locked}>
              <div className="as-meta">
                <div className="as-mi">
                  <span className="as-ml" id={`npc-status-${npc.id}`}>Status</span>
                  <SegmentedControl aria-labelledby={`npc-status-${npc.id}`} value={form.status}
                    options={(['active', 'deceased', 'unknown'] as NPC['status'][]).map(s => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) }))}
                    onChange={s => set('status', s)} />
                </div>
                {scope === 'world' && usedIn !== undefined && (
                  <div className="as-mi">
                    <span className="as-ml">Used in</span>
                    <span className="npc-used-in">
                      {usedIn === null ? '…' : usedIn.length === 0 ? <span className="as-hint">No campaign yet</span>
                        : usedIn.map((c, i) => (
                          <span key={c.id}>
                            {i > 0 && ', '}
                            {onOpenCampaign
                              // eslint-disable-next-line no-restricted-syntax -- a link to the campaign, styled as text
                              ? <button type="button" className="cm-linklike" onClick={() => onOpenCampaign(c.id)}>{c.name}</button>
                              : c.name}
                          </span>
                        ))}
                    </span>
                  </div>
                )}
              </div>
            </fieldset>

            {/* Whether the party has met them, and how they feel about it, is each table's own, so canon's lock doesn't cover them. */}
            {scope === 'campaign' && (
              <div className="as-grid-2">
                <div className="as-fl">
                  <span className="as-ll">Met by PCs</span>
                  <div>
                    {/* eslint-disable-next-line no-restricted-syntax -- an on/off toggle, styled .as-tog */}
                    <button type="button" className={`as-tog${form.met_by_pcs ? ' is-on' : ''}`} onClick={() => set('met_by_pcs', !form.met_by_pcs)}>
                      {form.met_by_pcs ? 'Yes' : 'No'}
                    </button>
                  </div>
                </div>
                <div className="as-fl">
                  <label className="as-ll" htmlFor={`npc-disp-${npc.id}`}>Toward the party</label>
                  <Input look="inline" id={`npc-disp-${npc.id}`} value={form.disposition ?? ''} onChange={e => set('disposition', e.target.value || null)} placeholder="Wary, friendly, owes them a favor…" maxLength={limitFor('npcs', 'disposition')} />
                </div>
              </div>
            )}

            <fieldset className="as-fieldset" disabled={locked}>
              <div className="as-grid-2">
                <div className="as-fl">
                  <span className="as-ll">Found at</span>
                  <SingleLink id={form.location_id} glyph="✦" placeholder="+ Link a place"
                    options={locations.filter(l => l.name).map(l => ({ id: l.id, label: l.name, detail: l.region ?? undefined }))}
                    onChange={id => set('location_id', id)} onOpen={onOpenLocation} disabled={locked} />
                  <WasText text={form.location} onClear={() => set('location', null)} disabled={locked} />
                </div>
                {scope === 'campaign' && (
                  <div className="as-fl">
                    <label className="as-ll" htmlFor={`npc-first-${npc.id}`}>First session #</label>
                    <Input look="inline" id={`npc-first-${npc.id}`} type="number" min={minFor('npcs', 'first_session')} max={maxFor('npcs', 'first_session')}
                      value={form.first_session ?? ''} onChange={e => set('first_session', e.target.value ? parseInt(e.target.value, 10) : null)} placeholder="e.g. 3" />
                  </div>
                )}
              </div>

              <div className="as-fl">
                <label className="as-ll">Description</label>
                <SlashField value={form.description ?? ''} onChange={v => set('description', v || null)} placeholder="Who they are, and what they look like…" minHeight="120px" maxLength={limitFor('npcs', 'description')} readOnly={locked} />
              </div>

              <div className="as-fl">
                <label className="as-ll">Factions</label>
                <FactionPillSelector selectedIds={form.faction_ids} onChange={ids => set('faction_ids', ids)} factions={factions} />
                <WasText text={form.affiliation} onClear={() => set('affiliation', null)} disabled={locked} />
              </div>

              {sections.shown('hooks') && (
                <div className="as-fl">
                  <label className="as-ll">Hooks &amp; motivations</label>
                  <SlashField value={form.hooks_motivations ?? ''} onChange={v => set('hooks_motivations', v || null)} placeholder="What drives this NPC? What plot hooks do they offer?" minHeight="96px" maxLength={limitFor('npcs', 'hooks_motivations')} readOnly={locked} />
                </div>
              )}

              {sections.shown('notes') && (
                <div className="as-fl">
                  <label className="as-ll">DM notes</label>
                  <SlashField value={form.dm_notes ?? ''} onChange={v => set('dm_notes', v || null)} placeholder="Private notes, secrets, plans…" minHeight="96px" maxLength={limitFor('npcs', 'dm_notes')} readOnly={locked} />
                </div>
              )}

              <AddSections hidden={sections.hidden} labels={OPTIONAL_LABEL} onAdd={sections.add} disabled={locked} />
            </fieldset>

            {scope === 'campaign' && (
              <div className="as-fl">
                <label className="as-ll">Session history</label>
                <SessionHistory entityType="npc" entityId={npc.id} />
              </div>
            )}
          </>
        )}

        {(tab === 'personality' || tab === 'ideals' || tab === 'flaws') && (
          <div className="as-fl">
            <span className="as-ll">{PROSE_TABS[tab].label}</span>
            <SlashField key={tab} value={form[tab] ?? ''} onChange={v => set(tab, v || null)} placeholder={PROSE_TABS[tab].placeholder} minHeight="160px" maxLength={limitFor('npcs', tab)} readOnly={locked} />
          </div>
        )}

        {tab === 'roleplay' && (
          <fieldset className="as-fieldset" disabled={locked}>
            <div className="as-fl">
              <span className="as-ll">Roleplay notes</span>
              <SlashField value={form.roleplay_notes ?? ''} onChange={v => set('roleplay_notes', v || null)} placeholder="How to play them: how they greet the party, what they say, what they hold back…" minHeight="160px" maxLength={limitFor('npcs', 'roleplay_notes')} readOnly={locked} />
            </div>
            <div className="as-fl">
              <label className="as-ll">Voice</label>
              <div className="as-grid-2">
                {([
                  ['accent', 'Accent & delivery', 'e.g. Gravelly baritone, speaks slowly'],
                  ['patterns', 'Speech patterns', 'e.g. Never finishes sentences'],
                  ['phrase', 'Signature phrase', 'e.g. "The gods have long ears…"'],
                  ['tics', 'Personality tics', 'e.g. Drums fingers, avoids eye contact'],
                ] as const).map(([key, label, ph]) => (
                  <div key={key} className="as-fl">
                    <label className="as-ll" htmlFor={`npc-voice-${key}-${npc.id}`}>{label}</label>
                    <Input look="inline" id={`npc-voice-${key}-${npc.id}`} value={voice[key] ?? ''} onChange={e => setVoiceField(key, e.target.value)} placeholder={ph} />
                  </div>
                ))}
              </div>
            </div>
          </fieldset>
        )}

        {tab === 'statblock' && (
          <>
            <fieldset className="as-fieldset" disabled={locked}>
              <div className="as-fl">
                <label className="as-ll">Stat sheet</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <SearchableSelect value={form.statblock_id} onChange={id => set('statblock_id', id)}
                    options={statblocks.map(m => ({ id: m.id, label: m.name }))} placeholder="Select stat sheet…" searchPlaceholder="Search stat sheets…" />
                  {form.statblock_id && onOpenStatBlock && (
                    <Button variant="primary" size="xs" onClick={() => onOpenStatBlock(form.statblock_id!)}>View</Button>
                  )}
                  {copySrd && <Button variant="ghost" size="xs" onClick={() => setSrdOpen(true)}>From the SRD…</Button>}
                </div>
              </div>
            </fieldset>
            {/* Outside the lock: its rolls change nothing here. */}
            {sheet && (isStatBlockEmpty(sheet)
              ? <p className="as-empty-note">No content for this stat sheet yet.</p>
              : <StatBlockBody m={sheet} />)}
          </>
        )}
      </EntityTabs>

      {/* Outside the canon lock's fieldset, which would disable the dialog's own buttons. */}
      {copySrd && (
        <SrdLibrary kind="monsters" open={srdOpen} onClose={() => setSrdOpen(false)} edition={edition}
          addLabel="Use for this NPC" note={srdNote}
          onAdd={async (m, ed) => {
            const id = await copySrd(m, ed, form.name);
            setForm(f => ({ ...f, statblock_id: id }));
          }} />
      )}
    </div>
  );
}
