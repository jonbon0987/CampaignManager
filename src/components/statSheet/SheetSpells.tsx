// A stat sheet's spells and cantrips as read at the table, set out as a stat
// block sets them out: cantrips, at-will spells, each level's slots, then the
// spells with uses of their own ("2/day each"). A box for each slot and use
// ticks off when it's spent; Long rest brings them all back. Without
// `onChange` (the SRD library's preview) the boxes only show.

import { Button } from '../ui/Button';
import { RollableText } from '../ui/RollableText';
import {
  anySpent, castingLine, levelLabel, ordinal, restoreAll, spellGroups, spendSlot, spendSpell,
  type SheetSpell, type Spellcasting,
} from '../../lib/spellcasting';
import { SheetSection } from './SheetAbilities';
import './statSheet.css';

/** Boxes for a slot's or a spell's uses; clicking one ticks off up to it, or back to just before it. */
export function UsePips({ total, used, label, onSet }: { total: number; used: number; label: string; onSet?: (used: number) => void }) {
  return (
    <span className="sb-pips" role="group" aria-label={`${label}: ${used} of ${total} used`}>
      {Array.from({ length: total }, (_, i) => i + 1).map(n => onSet ? (
        // eslint-disable-next-line no-restricted-syntax -- a use to tick off: a small box, not a labelled button
        <button key={n} type="button" className={`sb-pip${n <= used ? ' on' : ''}`}
          aria-label={`${label}, use ${n}`} aria-pressed={n <= used}
          title={n <= used ? 'Spent: click to get it back' : 'Click when it’s used'}
          onClick={() => onSet(n <= used ? n - 1 : n)}>{n <= used ? '✓' : ''}</button>
      ) : (
        <span key={n} className={`sb-pip is-static${n <= used ? ' on' : ''}`} aria-hidden>{n <= used ? '✓' : ''}</span>
      ))}
    </span>
  );
}

const names = (list: SheetSpell[]) => list.map(s => s.name).join(', ');

// A row's label, its slot boxes and its spells line up in columns with the other rows'.
function Row({ label, pips, children }: { label: string; pips?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="sb-spell-row">
      <span className="sb-spell-label">{label}</span>
      <span className="sb-spell-slots">{pips}</span>
      <span className="sb-spell-names">{children}</span>
    </div>
  );
}

export function SheetSpells({ sc, source, onChange }: { sc: Spellcasting; source: string; onChange?: (next: Spellcasting) => void }) {
  const g = spellGroups(sc);
  const line = castingLine(sc);
  // The spells with their own uses, by how many: "3/day each", "1/day each".
  const byUses = new Map<number, SheetSpell[]>();
  for (const s of g.limited) byUses.set(s.uses!, [...(byUses.get(s.uses!) ?? []), s]);
  const usesGroups = [...byUses].sort((a, b) => b[0] - a[0]);
  const nothing = g.cantrips.length + g.atWill.length + g.slotted.length + g.limited.length === 0;

  return (
    <SheetSection title="Spells & cantrips" className="is-spells"
      action={onChange && anySpent(sc) ? (
        <Button size="xs" variant="ghost" onClick={() => onChange(restoreAll(sc))} title="Get back every slot and use">↺ Long rest</Button>
      ) : undefined}>
      {line && <p className="sb-cast"><RollableText text={line} source={source} /></p>}
      <div className="sb-spell-rows">
        {g.cantrips.length > 0 && <Row label="Cantrips">{names(g.cantrips)}</Row>}
        {g.atWill.length > 0 && <Row label="At will">{names(g.atWill)}</Row>}
        {g.slotted.map(({ slot, spells }) => (
          <Row key={slot.level} label={`${ordinal(slot.level)} level`}
            pips={<UsePips total={slot.max} used={slot.used} label={`${ordinal(slot.level)}-level slots`}
              onSet={onChange && (n => onChange(spendSlot(sc, slot.level, n)))} />}>
            {spells.length ? names(spells) : <span className="sb-spell-none">slots only</span>}
          </Row>
        ))}
        {usesGroups.map(([uses, spells]) => (
          <Row key={uses} label={`${uses}/day${spells.length > 1 ? ' each' : ''}`}>
            {spells.map(s => (
              <span key={s.id} className="sb-spell-one">
                {s.name}
                {s.level ? <span className="sb-spell-level">{levelLabel(s.level)}</span> : null}
                <UsePips total={s.uses!} used={s.used} label={s.name} onSet={onChange && (n => onChange(spendSpell(sc, s.id, n)))} />
              </span>
            ))}
          </Row>
        ))}
        {nothing && <p className="sb-spell-none sb-spell-all" style={{ margin: 0 }}>No spells listed yet.</p>}
      </div>
    </SheetSection>
  );
}
