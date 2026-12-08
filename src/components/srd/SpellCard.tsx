// An SRD spell as the book sets it out: level and school, casting time, range,
// components, duration, what it does and what it does at higher levels. Shown
// in the SRD library's preview and under a stat sheet's spells at the table.

import { MarkdownContent } from '../ui/MarkdownContent';
import { SRD_SHORT, spellLine, type SrdEdition, type SrdSpell } from '../../lib/srd';

export function SpellCard({ spell, edition, heading = 'h3' }: {
  spell: SrdSpell;
  edition: SrdEdition;
  /** h3 in the library; a smaller heading where it sits inside a sheet. */
  heading?: 'h3' | 'h4';
}) {
  const Heading = heading;
  const facts: [string, string][] = [
    ['Casting time', spell.castingTime],
    ['Range', spell.range],
    ['Components', spell.components],
    ['Duration', spell.duration],
  ];
  return (
    <article className={`srd-entry srd-spell${heading === 'h4' ? ' is-inline' : ''}`} aria-label={spell.name}>
      <Heading className="srd-name">{spell.name}</Heading>
      <p className="srd-meta">{spellLine(spell)} · {SRD_SHORT[edition]}</p>
      <dl className="srd-facts">
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <MarkdownContent text={spell.text} />
      {spell.higher && (
        <div className="srd-higher">
          <span className="srd-higher-label">{spell.level === 0 ? 'Cantrip upgrade.' : 'At higher levels.'}</span>{' '}
          {spell.higher}
        </div>
      )}
      {spell.classes.length > 0 && <p className="srd-classes">{spell.classes.join(', ')}</p>}
    </article>
  );
}
