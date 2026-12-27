// The stat-sheet editor's spells and cantrips: how the creature casts, its
// spell slots by level, and each spell with its level and how many times it
// can be cast. Spells can be typed or picked from the SRD. Ticking uses off
// happens where the sheet is read (the rail).

import { useState } from 'react';
import { Button } from '../ui/Button';
import { SrdLibrary } from '../srd/SrdLibrary';
import { srdToSheetSpell, type SrdEdition, type SrdSpell } from '../../lib/srd';
import { IconButton } from '../ui/IconButton';
import { Input, Select } from '../ui/Input';
import {
  ABILITY_NAMES, emptySpellcasting, MAX_SLOTS, MAX_USES, newSpellId, ordinal,
  type SheetSpell, type SpellAbility, type Spellcasting,
} from '../../lib/spellcasting';
import './statSheet.css';

const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const num = (v: string, min: number, max: number): number | null => {
  const n = parseInt(v.replace(/^\+/, ''), 10);
  return Number.isNaN(n) ? null : Math.min(max, Math.max(min, n));
};

export function SpellsEditor({ value, onChange, idBase, edition }: {
  value: Spellcasting | null;
  onChange: (next: Spellcasting) => void;
  /** Makes the labels' ids unique on the page. */
  idBase: string;
  /** The SRD its spell picker opens on. */
  edition: SrdEdition;
}) {
  const sc = value ?? emptySpellcasting();
  const [srdOpen, setSrdOpen] = useState(false);
  const set = (patch: Partial<Spellcasting>) => onChange({ ...sc, ...patch });
  const slotMax = (level: number) => sc.slots.find(s => s.level === level)?.max ?? 0;

  const setSlot = (level: number, raw: string) => {
    const max = num(raw, 0, MAX_SLOTS) ?? 0;
    const rest = sc.slots.filter(s => s.level !== level);
    const prev = sc.slots.find(s => s.level === level);
    set({ slots: (max ? [...rest, { level, max, used: Math.min(prev?.used ?? 0, max) }] : rest).sort((a, b) => a.level - b.level) });
  };

  const setSpell = (id: string, patch: Partial<SheetSpell>) =>
    set({ spells: sc.spells.map(s => {
      if (s.id !== id) return s;
      const next = { ...s, ...patch };
      return { ...next, used: next.uses ? Math.min(next.used, next.uses) : 0 };
    }) });
  const addSpell = () => {
    // A new row takes the level of the one above it: spells are usually entered a level at a time.
    const last = sc.spells.at(-1);
    set({ spells: [...sc.spells, { id: newSpellId(), name: '', level: last?.level ?? 0, uses: null, used: 0 }] });
  };
  const removeSpell = (id: string) => set({ spells: sc.spells.filter(s => s.id !== id) });
  const has = (name: string) => sc.spells.some(s => s.name.trim().toLowerCase() === name.toLowerCase());
  // An SRD spell joins at its level: cast from that level's slots, or at will until it's given uses.
  const addFromSrd = (s: SrdSpell) => { if (!has(s.name)) set({ spells: [...sc.spells, srdToSheetSpell(s)] }); };


  const usesHint = (s: SheetSpell) =>
    s.level === 0 ? 'At will' : s.level != null && slotMax(s.level) ? 'Slot' : 'At will';

  return (
    <div className="ss">
      <div className="ss-casting">
        <div className="as-fl" style={{ marginBottom: 0 }}>
          <label className="as-ll" htmlFor={`${idBase}-ability`}>Spellcasting ability</label>
          <Select look="inline" id={`${idBase}-ability`} value={sc.ability ?? ''}
            onChange={e => set({ ability: (e.target.value || null) as SpellAbility | null })}>
            <option value="">—</option>
            {(Object.keys(ABILITY_NAMES) as SpellAbility[]).map(a => <option key={a} value={a}>{ABILITY_NAMES[a]}</option>)}
          </Select>
        </div>
        <div className="as-fl" style={{ marginBottom: 0 }}>
          <label className="as-ll" htmlFor={`${idBase}-dc`}>Spell save DC</label>
          <Input look="inline" id={`${idBase}-dc`} type="number" inputMode="numeric" min={1} max={40} placeholder="e.g. 14"
            value={sc.save_dc ?? ''} onChange={e => set({ save_dc: num(e.target.value, 1, 40) })} />
        </div>
        <div className="as-fl" style={{ marginBottom: 0 }}>
          <label className="as-ll" htmlFor={`${idBase}-atk`}>Spell attack</label>
          <Input look="inline" id={`${idBase}-atk`} type="number" inputMode="numeric" min={-10} max={30} placeholder="to hit, e.g. 6"
            value={sc.attack ?? ''} onChange={e => set({ attack: num(e.target.value, -10, 30) })} />
        </div>
      </div>

      <div className="as-fl" style={{ marginBottom: 14 }}>
        <span className="as-ll" id={`${idBase}-slots`}>Spell slots per level</span>
        <div className="ss-slots" role="group" aria-labelledby={`${idBase}-slots`}>
          {LEVELS.map(level => (
            <div key={level} className="ss-slot">
              <Input look="inline" type="number" inputMode="numeric" min={0} max={MAX_SLOTS} placeholder="—"
                aria-label={`${ordinal(level)}-level slots`}
                value={slotMax(level) || ''} onChange={e => setSlot(level, e.target.value)} />
              <span className="ss-slot-label" aria-hidden>{ordinal(level)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="ss-list">
        {sc.spells.length > 0 ? (
          <div className="ss-spell-head" aria-hidden>
            <span>Spell</span><span>Level</span><span title="Times it can be cast before a long rest. Leave blank for at will, or to cast it from slots.">Uses</span><span />
          </div>
        ) : (
          <p className="ss-empty">No spells yet. Add cantrips and spells, with how many times each can be cast.</p>
        )}
        {sc.spells.map((s, i) => (
          <div key={s.id} className="ss-spell-row">
            <Input look="inline" value={s.name} placeholder="e.g. Fireball" maxLength={120} aria-label={`Spell ${i + 1} name`}
              autoFocus={i === sc.spells.length - 1 && !s.name}
              onChange={e => setSpell(s.id, { name: e.target.value })} />
            <Select look="inline" value={s.level ?? ''} aria-label={`${s.name || `Spell ${i + 1}`} level`}
              onChange={e => setSpell(s.id, { level: e.target.value === '' ? null : Number(e.target.value), ...(e.target.value === '0' ? { uses: null } : {}) })}>
              <option value="">—</option>
              <option value="0">Cantrip</option>
              {LEVELS.map(l => <option key={l} value={l}>{ordinal(l)} level</option>)}
            </Select>
            <Input look="inline" type="number" inputMode="numeric" min={1} max={MAX_USES} disabled={s.level === 0}
              placeholder={usesHint(s)} aria-label={`${s.name || `Spell ${i + 1}`}: times it can be cast`}
              title="Times it can be cast before a long rest. Blank: at will, or from its level's slots."
              value={s.uses ?? ''} onChange={e => setSpell(s.id, { uses: num(e.target.value, 0, MAX_USES) || null })} />
            <IconButton title="Remove spell" aria-label={`Remove ${s.name || `spell ${i + 1}`}`} onClick={() => removeSpell(s.id)}>✕</IconButton>
          </div>
        ))}
        <div className="srd-from">
          <Button size="xs" variant="secondary" onClick={addSpell}>+ Add spell</Button>
          <Button size="xs" variant="ghost" onClick={() => setSrdOpen(true)}>+ From the SRD…</Button>
        </div>
      </div>
      <SrdLibrary kind="spells" open={srdOpen} onClose={() => setSrdOpen(false)} edition={edition} keepOpen
        addLabel="Add to sheet" added={has} onAdd={addFromSrd} />
    </div>
  );
}
