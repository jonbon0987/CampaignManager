// The SRD library: the System Reference Document's monsters, items (magic
// items and everyday equipment) or spells, 2014 or 2024, to browse and copy
// into the campaign. It opens wherever one of those can be used (stat sheets,
// NPCs, encounters, random tables, scenes, Play, items, a sheet's spells);
// what adding one does is the caller's.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from '../Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';
import { ListRow } from '../ui/ListDetail';
import { MarkdownContent } from '../ui/MarkdownContent';
import { StatBlockBody } from '../tabs/CreatureStatblocks';
import { SpellCard } from './SpellCard';
import { ITEM_TYPES, RARITIES, rarity } from '../../lib/items';
import { ordinal } from '../../lib/spellcasting';
import {
  CR_ORDER, SRD_CREDIT, SRD_SHORT, baseType, filterItems, filterMonsters, filterSpells, loadSrdItems, loadSrdMonsters,
  loadSrdSpells, spellLine, srdToStatblock,
  type SrdEdition, type SrdItem, type SrdItemSource, type SrdMonster, type SrdSpell,
} from '../../lib/srd';
import type { MonsterStatblock } from '../../lib/database.types';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Input, Select } from '../ui/Input';

const MONSTER_TYPES = ['aberration', 'beast', 'celestial', 'construct', 'dragon', 'elemental', 'fey', 'fiend', 'giant', 'humanoid', 'monstrosity', 'ooze', 'plant', 'undead'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Common {
  open: boolean;
  onClose: () => void;
  /** The campaign's rules, which the library starts on. */
  edition: SrdEdition;
  /** The add button: "Add to stat sheets". */
  addLabel: string;
  /** A line under the preview about what adding this one will do, if it's worth saying. */
  note?: (name: string) => string | null;
  /**
   * Stays open after adding, for picking several (a sheet's spells): the
   * button that closes it reads Done.
   */
  keepOpen?: boolean;
  /** Already there (a spell on the sheet): its row is ticked and it can't be added twice. */
  added?: (name: string) => boolean;
}

type Props =
  | (Common & { kind: 'monsters'; onAdd: (m: SrdMonster, edition: SrdEdition) => Promise<void> })
  | (Common & {
    kind: 'items';
    /** Which lists it offers; both unless the caller says (a magic-item table wants magic items). */
    sources?: SrdItemSource[];
    onAdd: (i: SrdItem, edition: SrdEdition, source: SrdItemSource) => Promise<void>;
  })
  | (Common & { kind: 'spells'; onAdd: (s: SrdSpell, edition: SrdEdition) => Promise<void> | void });

type Entry = SrdMonster | SrdItem | SrdSpell;

/** Mounted only while open, so each opening starts fresh. */
export function SrdLibrary(props: Props) {
  if (!props.open) return null;
  return <Library {...props} />;
}

const NOUN = { monsters: 'creatures', magic: 'magic items', equipment: 'pieces of equipment', spells: 'spells' } as const;

function Library(props: Props) {
  const { kind, onClose, addLabel, note, keepOpen, added } = props;
  const sources: SrdItemSource[] = kind === 'items' ? props.sources ?? ['magic', 'equipment'] : [];
  const [edition, setEdition] = useState<SrdEdition>(props.edition);
  const [source, setSource] = useState<SrdItemSource>(sources[0] ?? 'magic');
  const [list, setList] = useState<Entry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [minCr, setMinCr] = useState('');
  const [maxCr, setMaxCr] = useState('');
  const [rare, setRare] = useState('');
  const [level, setLevel] = useState('');
  const [cls, setCls] = useState('');
  const [school, setSchool] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  // What was added while it stayed open, to say so.
  const [justAdded, setJustAdded] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // The list is fetched the first time it's shown, then kept.
  useEffect(() => {
    let live = true;
    const load: Promise<Entry[]> = kind === 'monsters' ? loadSrdMonsters(edition)
      : kind === 'spells' ? loadSrdSpells(edition)
      : loadSrdItems(edition, source);
    load.then(l => { if (live) { setList(l); setFailed(false); } }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [kind, edition, source]);

  const shown: Entry[] = useMemo(() => {
    if (!list) return [];
    if (kind === 'monsters') return filterMonsters(list as SrdMonster[], { q, type, minCr, maxCr });
    if (kind === 'spells') return filterSpells(list as SrdSpell[], { q, level: level === '' ? null : Number(level), cls, school });
    return source === 'magic'
      ? filterItems(list as SrdItem[], { q, type, rarity: rare })
      : filterItems(list as SrdItem[], { q, kind: type });
  }, [kind, source, list, q, type, minCr, maxCr, rare, level, cls, school]);
  const selected = shown.find(e => e.id === selectedId) ?? shown[0] ?? null;

  // The choices a filter offers, from what the list holds (equipment's kinds, spells' classes and schools).
  const options = useMemo(() => {
    const uniq = (vals: string[]) => [...new Set(vals.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (!list) return { kinds: [], classes: [], schools: [] };
    if (kind === 'spells') {
      const spells = list as SrdSpell[];
      return { kinds: [], classes: uniq(spells.flatMap(s => s.classes)), schools: uniq(spells.map(s => s.school)) };
    }
    return { kinds: kind === 'items' && source === 'equipment' ? uniq((list as SrdItem[]).map(i => i.line)) : [], classes: [], schools: [] };
  }, [kind, source, list]);

  useEffect(() => {
    listRef.current?.querySelector('.cm-row.is-active')?.scrollIntoView({ block: 'nearest' });
  }, [selected?.id]);

  const refilter = <T,>(set: (v: T) => void) => (v: T) => { set(v); setSelectedId(null); };

  const switchEdition = (ed: SrdEdition) => {
    if (ed === edition) return;
    setEdition(ed);
    setSelectedId(null);
    setList(null);
  };
  const switchSource = (s: SrdItemSource) => {
    if (s === source) return;
    setSource(s);
    setType('');
    setRare('');
    setSelectedId(null);
    setList(null);
  };

  const isAdded = (e: Entry | null) => !!e && !!added?.(e.name);

  const add = async () => {
    if (!selected || adding || isAdded(selected)) return;
    setAdding(true);
    setError('');
    try {
      if (props.kind === 'monsters') await props.onAdd(selected as SrdMonster, edition);
      else if (props.kind === 'spells') await props.onAdd(selected as SrdSpell, edition);
      else await props.onAdd(selected as SrdItem, edition, source);
      if (keepOpen) {
        setJustAdded(a => [...a, selected.name]);
        setAdding(false);
        searchRef.current?.focus();
      } else {
        onClose();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add it.');
      setAdding(false);
    }
  };

  // Arrow keys move through the list from the search box; Enter adds.
  const onSearchKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); void add(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const at = selected ? shown.indexOf(selected) : -1;
    const next = shown[Math.min(shown.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next) setSelectedId(next.id);
  };

  const noun = kind === 'items' ? NOUN[source] : NOUN[kind];
  const credit = SRD_CREDIT[edition];
  const selectedNote = selected && note ? note(selected.name) : null;
  const title = kind === 'monsters' ? 'SRD creatures' : kind === 'spells' ? 'SRD spells'
    : sources.length > 1 ? 'SRD items' : source === 'magic' ? 'SRD magic items' : 'SRD equipment';
  const placeholder = kind === 'monsters' ? 'Search creatures, e.g. goblin, dragon'
    : kind === 'spells' ? 'Search spells, e.g. fireball, shield'
    : source === 'magic' ? 'Search magic items, e.g. cloak, +1' : 'Search equipment, e.g. rope, longsword';

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={title}
      size="xl"
      footer={
        <div className="srd-foot">
          <p className="srd-credit">
            Contains material from the <a href={credit.url} target="_blank" rel="noreferrer">{credit.name}</a> by
            Wizards of the Coast LLC, licensed under <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">CC BY 4.0</a>,
            trimmed to fit. Compiled by <a href="https://github.com/5e-bits/5e-srd-api" target="_blank" rel="noreferrer">5e-bits</a> (MIT).
          </p>
          <div className="srd-actions">
            {error && <span className="srd-error" role="alert">{error}</span>}
            {keepOpen && justAdded.length > 0 && !error && (
              <span className="srd-added" role="status">Added {justAdded.length === 1 ? justAdded[0] : `${justAdded.length}`}</span>
            )}
            <Button variant="secondary" onClick={onClose}>{keepOpen && justAdded.length ? 'Done' : 'Cancel'}</Button>
            <Button variant="primary" onClick={() => void add()} disabled={!selected || adding || isAdded(selected)}>
              {adding ? 'Adding…' : isAdded(selected) ? 'Already added' : addLabel}
            </Button>
          </div>
        </div>
      }
    >
      <div className="srd">
        <div className="srd-bar">
          <SegmentedControl aria-label="Rules" value={edition}
            options={(['2014', '2024'] as const).map(ed => ({ value: ed, label: `${ed} · ${SRD_SHORT[ed]}` }))}
            onChange={switchEdition} />
          {sources.length > 1 && (
            <SegmentedControl aria-label="List" value={source}
              options={sources.map(s => ({ value: s, label: s === 'magic' ? 'Magic items' : 'Equipment' }))}
              onChange={switchSource} />
          )}
          <Input ref={searchRef} look="inline" className="srd-search" type="search" value={q} autoFocus aria-label={`Search ${noun.replace('pieces of ', '')}`}
            placeholder={placeholder} onChange={e => refilter(setQ)(e.target.value)} onKeyDown={onSearchKey} />
          <div className="srd-filters">
            {kind === 'monsters' && (
              <>
                <Select look="inline" value={type} aria-label="Type" onChange={e => refilter(setType)(e.target.value)}>
                  <option value="">All types</option>
                  {MONSTER_TYPES.map(t => <option key={t} value={t}>{cap(t)}</option>)}
                </Select>
                <span className="srd-cr">
                  <Select look="inline" value={minCr} aria-label="Lowest CR" onChange={e => refilter(setMinCr)(e.target.value)}>
                    <option value="">CR any</option>
                    {CR_ORDER.map(c => <option key={c} value={c}>CR {c}</option>)}
                  </Select>
                  <span aria-hidden>to</span>
                  <Select look="inline" value={maxCr} aria-label="Highest CR" onChange={e => refilter(setMaxCr)(e.target.value)}>
                    <option value="">any</option>
                    {CR_ORDER.map(c => <option key={c} value={c}>{c}</option>)}
                  </Select>
                </span>
              </>
            )}
            {kind === 'items' && source === 'magic' && (
              <>
                <Select look="inline" value={type} aria-label="Type" onChange={e => refilter(setType)(e.target.value)}>
                  <option value="">All types</option>
                  {ITEM_TYPES.filter(t => !['gear', 'treasure', 'other'].includes(t.id)).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </Select>
                <Select look="inline" value={rare} aria-label="Rarity" onChange={e => refilter(setRare)(e.target.value)}>
                  <option value="">Any rarity</option>
                  {RARITIES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                </Select>
              </>
            )}
            {kind === 'items' && source === 'equipment' && (
              <Select look="inline" value={type} aria-label="Kind" onChange={e => refilter(setType)(e.target.value)}>
                <option value="">All kinds</option>
                {options.kinds.map(k => <option key={k} value={k}>{k}</option>)}
              </Select>
            )}
            {kind === 'spells' && (
              <>
                <Select look="inline" value={level} aria-label="Level" onChange={e => refilter(setLevel)(e.target.value)}>
                  <option value="">Any level</option>
                  <option value="0">Cantrip</option>
                  {Array.from({ length: 9 }, (_, i) => i + 1).map(l => <option key={l} value={l}>{ordinal(l)} level</option>)}
                </Select>
                <Select look="inline" value={cls} aria-label="Class" onChange={e => refilter(setCls)(e.target.value)}>
                  <option value="">Any class</option>
                  {options.classes.map(c => <option key={c} value={c}>{c}</option>)}
                </Select>
                <Select look="inline" value={school} aria-label="School" onChange={e => refilter(setSchool)(e.target.value)}>
                  <option value="">Any school</option>
                  {options.schools.map(c => <option key={c} value={c}>{c}</option>)}
                </Select>
              </>
            )}
          </div>
        </div>

        {failed ? (
          <div className="cm-empty is-inline">The SRD library couldn’t be loaded. Check the connection and open it again.</div>
        ) : !list ? (
          <div className="cm-empty is-inline">Opening the {SRD_SHORT[edition]}…</div>
        ) : (
          <div className="srd-split">
            <div className="srd-list" ref={listRef}>
              <div className="srd-count" aria-live="polite">
                {shown.length === list.length ? `${list.length} ${noun}` : `${shown.length} of ${list.length} ${noun}`}
              </div>
              {shown.length === 0
                ? <div className="cm-empty is-inline">Nothing matches. Try fewer filters, or the other edition.</div>
                : shown.map(e => (
                  <ListRow key={e.id} active={selected?.id === e.id} onClick={() => setSelectedId(e.id)}
                    glyph={kind === 'monsters' ? '◆' : kind === 'spells' ? '✧' : '✠'} title={e.name} subtitle={rowLine(e, kind)}
                    meta={isAdded(e) ? '✓' : undefined} />
                ))}
            </div>
            <div className="srd-preview">
              {selected && (kind === 'monsters'
                ? <MonsterPreview m={selected as SrdMonster} edition={edition} />
                : kind === 'spells'
                  ? <SpellCard spell={selected as SrdSpell} edition={edition} />
                  : <ItemPreview i={selected as SrdItem} />)}
              {selectedNote && <p className="as-hint srd-note">{selectedNote}</p>}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function rowLine(e: Entry, kind: Props['kind']): string {
  if (kind === 'monsters') {
    const m = e as SrdMonster;
    return [`CR ${m.cr}`, baseType(m.type), `${m.xp.toLocaleString()} XP`].join(' · ');
  }
  if (kind === 'spells') {
    const s = e as SrdSpell;
    return [spellLine(s), s.concentration && 'concentration'].filter(Boolean).join(' · ');
  }
  const i = e as SrdItem;
  if (!i.rarityText) return [i.line, i.cost].filter(Boolean).join(' · ');
  return [ITEM_TYPES.find(t => t.id === i.type)?.label, i.rarityText.toLowerCase() || null, i.attunement && 'attunement'].filter(Boolean).join(' · ');
}

/** The stat block as it will be saved. */
function MonsterPreview({ m, edition }: { m: SrdMonster; edition: SrdEdition }) {
  const sheet = { ...srdToStatblock(m, edition), id: m.id } as MonsterStatblock;
  return (
    <article className="srd-entry">
      <h3 className="srd-name">{m.name}</h3>
      <p className="srd-meta">CR {m.cr} · {m.xp.toLocaleString()} XP · {SRD_SHORT[edition]}</p>
      <StatBlockBody m={sheet} />
    </article>
  );
}

function ItemPreview({ i }: { i: SrdItem }) {
  const r = rarity(i.rarity);
  const facts = [i.cost, i.weight].filter(Boolean).join(' · ');
  return (
    <article className="srd-entry">
      <h3 className="srd-name">{i.name}</h3>
      <p className="srd-meta">{i.line}{r && <> <Badge color={r.color}>{r.label}</Badge></>}{facts && <> · {facts}</>}</p>
      <MarkdownContent text={i.text} />
    </article>
  );
}
