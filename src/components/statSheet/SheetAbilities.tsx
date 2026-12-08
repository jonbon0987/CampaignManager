// A stat sheet's abilities as read at the table: each section (Traits,
// Actions, Bonus actions…) under its own heading, each entry with its name set
// apart, attack and damage numbers as dice to click. The spells follow, then
// the sheet's DM notes (in StatBlockBody).

import type { ReactNode } from 'react';
import { StatBlockText } from '../ui/StatBlockText';
import { hasSectionText, parseSections, sectionEntries, SHEET_SECTIONS, type SheetEntry } from '../../lib/statSections';
import './statSheet.css';

// **bold** and *italic* runs; an asterisk that opens no run (a footnote, "mage armor*") stays as it is.
const EMPHASIS = /(\*\*[^*\n]+?\*\*|(?<![\w*])\*(?![\s*,.])[^*\n]+?(?<!\s)\*(?![\w*]))/g;

/** A line of sheet text: links as chips, dice to roll, bold and italic shown as such. */
export function SheetInline({ text, source }: { text: string; source: string }) {
  const parts = text.split(EMPHASIS);
  return (
    <>
      {parts.map((p, i) => {
        if (!p) return null;
        if (i % 2 === 1 && p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i}><StatBlockText as="span" text={p.slice(2, -2)} rollableFor={source} /></strong>;
        if (i % 2 === 1 && p.startsWith('*') && p.endsWith('*')) return <em key={i}><StatBlockText as="span" text={p.slice(1, -1)} rollableFor={source} /></em>;
        return <StatBlockText key={i} as="span" text={p} rollableFor={source} />;
      })}
    </>
  );
}

function Entry({ entry, source }: { entry: SheetEntry; source: string }) {
  return (
    <p className={`sb-entry${entry.item ? ' is-item' : ''}`}>
      {entry.name && <><span className="sb-entry-name">{entry.name}.</span>{' '}</>}
      <SheetInline text={entry.text} source={source} />
    </p>
  );
}

/** One section with its heading; `action` sits at the heading's end (the spells' Long rest). */
export function SheetSection({ title, className = '', action, children }: { title: string; className?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={`sb-sec ${className}`.trim()} aria-label={title}>
      {/* The action sits beside the heading, not in it, so the heading reads as just its title. */}
      <div className="sb-sec-h"><h4 className="sb-sec-h-text">{title}</h4>{action}</div>
      {children}
    </section>
  );
}

/** The abilities text, in its sections. `spells` goes after the last of them. */
export function SheetAbilities({ content, source, spells }: { content: string | null; source: string; spells?: ReactNode }) {
  const s = parseSections(content);
  const overview = sectionEntries(s.overview);
  return (
    <div className="sb-secs">
      {/* Before the sections: the type line ("Small humanoid, neutral evil"), or a sheet written before there were sections. */}
      {overview.length > 0 && (
        <div className={`sb-overview${hasSectionText(s) ? '' : ' is-plain'}`}>{overview.map((e, i) => <Entry key={i} entry={e} source={source} />)}</div>
      )}
      {SHEET_SECTIONS.map(({ key, label }) => s[key] && (
        <SheetSection key={key} title={label}>
          {sectionEntries(s[key]).map((e, i) => <Entry key={i} entry={e} source={source} />)}
        </SheetSection>
      ))}
      {spells}
    </div>
  );
}
