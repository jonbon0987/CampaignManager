// A stat sheet's spells and cantrips as read at the table, set out as a stat
// block sets them out: cantrips, at-will spells, each level's slots, then the
// spells with uses of their own ("2/day each"). A box for each slot and use
// ticks off when it's spent; Long rest brings them all back. Without
// `onChange` (the SRD library's preview) the boxes only show.
//
// A spell the SRD has is a link: it opens what the spell does under the list.

import { Fragment, useState } from 'react';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { RollableText } from '../ui/RollableText';
import { SpellCard } from '../srd/SpellCard';
import type { Caster } from '../../lib/spellTailor';
import { useSrdEdition } from '../../hooks/useSrdEdition';
import { useSrdSpells } from '../../hooks/useSrdSpells';
import { findSrdSpell, type SrdEdition, type SrdSpell } from '../../lib/srd';
import {
  anySpent, castingLine, levelLabel, ordinal, restoreAll, spellGroups, spendSlot, spendSpell,
  type SheetSpell, type Spellcasting,
} from '../../lib/spellcasting';
import { SheetSection } from './SheetAbilities';
import './statSheet.css';

/**
 * Boxes for a slot's or a spell's uses; clicking one ticks off up to it, or back to just before it.
 * Every box holds its tick, hidden until spent, so ticking one doesn't move the row's baseline.
 */
export function UsePips({ total, used, label, onSet }: { total: number; used: number; label: string; onSet?: (used: number) => void }) {
  return (
    <span className="sb-pips" role="group" aria-label={`${label}: ${used} of ${total} used`}>
      {Array.from({ length: total }, (_, i) => i + 1).map(n => onSet ? (
        // eslint-disable-next-line no-restricted-syntax -- a use to tick off: a small box, not a labelled button
        <button key={n} type="button" className={`sb-pip${n <= used ? ' on' : ''}`}
          aria-label={`${label}, use ${n}`} aria-pressed={n <= used}
          title={n <= used ? 'Spent: click to get it back' : 'Click when it’s used'}
          onClick={() => onSet(n <= used ? n - 1 : n)}>✓</button>
      ) : (
        <span key={n} className={`sb-pip is-static${n <= used ? ' on' : ''}`} aria-hidden>✓</span>
      ))}
    </span>
  );
}

/** A spell's name: a link to what it does when the SRD has it. */
function SpellName({ spell, srd, openId, onOpen }: { spell: SheetSpell; srd: SrdSpell[] | null; openId: string | null; onOpen: (s: SrdSpell | null) => void }) {
  const found = srd ? findSrdSpell(srd, spell.name) : null;
  if (!found) return <>{spell.name}</>;
  const open = openId === found.id;
  return (
    // eslint-disable-next-line no-restricted-syntax -- a spell's name in a line of them, opening what it does
    <button type="button" className={`sb-spell-link${open ? ' is-open' : ''}`} aria-expanded={open}
      title={open ? 'Hide what it does' : `What ${found.name} does`} onClick={() => onOpen(open ? null : found)}>
      {spell.name}
    </button>
  );
}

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

export function SheetSpells({ sc, source, onChange, edition, caster }: {
  sc: Spellcasting;
  source: string;
  onChange?: (next: Spellcasting) => void;
  /** The SRD the sheet was copied from; otherwise the campaign's rules. */
  edition?: SrdEdition | null;
  /** What the sheet casts with, so an opened spell reads with its DC, to-hit and modifier. */
  caster?: Caster | null;
}) {
  const g = spellGroups(sc);
  const line = castingLine(sc);
  const fallback = useSrdEdition();
  const ed = edition ?? fallback;
  const srd = useSrdSpells(ed, sc.spells.length > 0);
  const [open, setOpen] = useState<SrdSpell | null>(null);
  // Each name keeps its comma, so a line breaks after "Greater Invisibility," and not before the comma.
  const names = (list: SheetSpell[]) => list.map((s, i) => (
    <Fragment key={s.id}>
      <span className="sb-spell-item"><SpellName spell={s} srd={srd} openId={open?.id ?? null} onOpen={setOpen} />{i < list.length - 1 && ','}</span>
      {i < list.length - 1 && ' '}
    </Fragment>
  ));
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
                <SpellName spell={s} srd={srd} openId={open?.id ?? null} onOpen={setOpen} />
                {s.level ? <span className="sb-spell-level">{levelLabel(s.level)}</span> : null}
                <UsePips total={s.uses!} used={s.used} label={s.name} onSet={onChange && (n => onChange(spendSpell(sc, s.id, n)))} />
              </span>
            ))}
          </Row>
        ))}
        {nothing && <p className="sb-spell-none sb-spell-all" style={{ margin: 0 }}>No spells listed yet.</p>}
      </div>
      {open && (
        <div className="sb-spell-card">
          <IconButton className="sb-spell-card-close" title="Close" aria-label={`Close ${open.name}`} onClick={() => setOpen(null)}>✕</IconButton>
          <SpellCard spell={open} edition={ed} heading="h4" caster={caster} casterName={source} />
        </div>
      )}
    </SheetSection>
  );
}
