// An SRD spell as the book sets it out: level and school, casting time, range,
// components, duration, what it does and what it does at higher levels. Shown
// in the SRD library's preview and under a stat sheet's spells at the table.
// Under a sheet it reads as that sheet casts it: its save DC after each saving
// throw, its to-hit after a spell attack, its modifier added to the dice.

import type { ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { MarkdownContent } from '../ui/MarkdownContent';
import { RollChip } from '../ui/RollableText';
import { SRD_SHORT, spellLine, type SrdEdition, type SrdSpell } from '../../lib/srd';
import { parseDice } from '../../lib/dice';
import { casterLine, tailorSpell, TAILOR_HREF, type Caster } from '../../lib/spellTailor';

const textOf = (children: ReactNode): string =>
  Array.isArray(children) ? children.map(textOf).join('') : typeof children === 'string' || typeof children === 'number' ? String(children) : '';
const signedNumber = (text: string) => {
  const m = text.match(/([+-])\s*(\d+)/);
  return m ? Number(m[1] + m[2]) : null;
};

/** Markdown with the "#sbt-…" links tailorSpellText makes drawn as values and dice. */
function tailoredParts(source: string, inline: boolean): Components {
  return {
    ...(inline ? { p: ({ children }) => <>{children}</> } : {}),
    a: ({ href, title, children }) => {
      if (!href?.startsWith(TAILOR_HREF)) return <a href={href} title={title ?? undefined}>{children}</a>;
      const text = textOf(children);
      const tag = href.slice(TAILOR_HREF.length);
      const inBrackets = tag.startsWith('p-');
      const kind = inBrackets ? tag.slice(2) : tag;
      const mod = signedNumber(text);
      const spec = kind === 'dice' ? parseDice(text) : null;
      const chip = spec ? <RollChip text={text} rollable={{ kind: 'damage', spec }} source={source} what={text} />
        : kind === 'attack' && mod != null ? <RollChip text={text} rollable={{ kind: 'attack', mod }} source={source} />
        : kind === 'check' && mod != null ? <RollChip text={text} rollable={{ kind: 'check', mod, label: text }} source={source} />
        : <span className="srd-tailor" title={title ?? undefined}>{text}</span>;
      // The brackets stay on the chip's line.
      return inBrackets ? <span className="srd-paren">({chip})</span> : chip;
    },
  };
}

export function SpellCard({ spell, edition, heading = 'h3', caster, casterName }: {
  spell: SrdSpell;
  edition: SrdEdition;
  /** h3 in the library; a smaller heading where it sits inside a sheet. */
  heading?: 'h3' | 'h4';
  /** The sheet casting it, to read the spell with its numbers. */
  caster?: Caster | null;
  casterName?: string;
}) {
  const Heading = heading;
  const facts: [string, string][] = [
    ['Casting time', spell.castingTime],
    ['Range', spell.range],
    ['Components', spell.components],
    ['Duration', spell.duration],
  ];
  const source = [casterName, spell.name].filter(Boolean).join(' · ');
  // As the sheet casts it, with only the numbers this spell uses: a save spell has a DC, not a to-hit.
  const body = caster ? tailorSpell(spell.text, caster) : null;
  const higher = caster && spell.higher ? tailorSpell(spell.higher, caster) : null;
  const line = caster && body ? casterLine(caster, new Set([...body.uses, ...(higher?.uses ?? [])])) : '';
  const label = <span className="srd-higher-label">{spell.level === 0 ? 'Cantrip upgrade.' : 'At higher levels.'}</span>;
  return (
    <article className={`srd-entry srd-spell${heading === 'h4' ? ' is-inline' : ''}`} aria-label={spell.name}>
      <Heading className="srd-name">{spell.name}</Heading>
      <p className="srd-meta">{spellLine(spell)} · {SRD_SHORT[edition]}</p>
      <dl className="srd-facts">
        {facts.filter(([, v]) => v).map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      {body ? (
        <>
          {line && (
            <p className="srd-caster">
              <span className="srd-caster-label">{casterName ? `As ${casterName} casts it` : 'As cast'}</span> · {line}
            </p>
          )}
          <div className="markdown-preview">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={tailoredParts(source, false)}>{body.markdown}</ReactMarkdown>
          </div>
          {higher && (
            <div className="srd-higher">
              {label}{' '}
              <ReactMarkdown remarkPlugins={[remarkGfm]} components={tailoredParts(source, true)}>{higher.markdown}</ReactMarkdown>
            </div>
          )}
        </>
      ) : (
        <>
          <MarkdownContent text={spell.text} />
          {spell.higher && <div className="srd-higher">{label}{' '}{spell.higher}</div>}
        </>
      )}
      {spell.classes.length > 0 && <p className="srd-classes">{spell.classes.join(', ')}</p>}
    </article>
  );
}
