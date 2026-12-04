// The app's Markdown (with @-mentions) drawn as PDF text: paragraphs, headings,
// bold and italic, lists, quotes, "> [!note]" callouts, tables and rules.
// Mentions become plain names. Pictures in the text are left out.

import type { ReactNode } from 'react';
import { Text, View } from '@react-pdf/renderer';
import type { Style } from '@react-pdf/stylesheet';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import type { Nodes, Parents, PhrasingContent, RootContent, Table } from 'mdast';
import { refsToNames } from '../slashMarkdown';
import type { PdfStyles } from './theme';

/**
 * Text as EB Garamond can draw it. Arrows become words, a few symbols become
 * their nearest letters, and anything else outside the Latin letters and
 * punctuation the font carries is dropped: react-pdf draws a wrong glyph for a
 * character the font lacks, which is worse than leaving it out.
 */
export function pdfText(text: string): string {
  return text
    .replace(/\s*(?:→|⟶|➜|➔|⇒|->)\s*/g, ' to ')
    .replace(/\s*(?:←|⟵|⇐|<-)\s*/g, ' from ')
    .replace(/[★☆✦✧]/g, '*')
    .replace(/[✓✔☑]/g, '[x]')
    .replace(/[☐]/g, '[ ]')
    .replace(/[^\t\n\r\u0020-\u007E\u00A0-\u024F\u1E00-\u1E9F\u1EF2-\u1EFF\u2010-\u2027\u2030-\u203A\u2044\u20AC\u2122\u2212]/gu, '')
    .replace(/[ \t]{2,}/g, ' ');
}

/** A line of only ❦ marks (with spaces or · between them): the editor's divider. */
const isDividerLine = (line: string) => {
  const marks = line.replace(/[ \t\r·]/g, '');
  return marks !== '' && [...marks].every(ch => ch === '❦');
};

/** The Markdown tree of a field, mentions already written as names. */
export function parseMarkdown(md: string) {
  // The editor's ❦ dividers become ··· first, since the font can't draw ❦.
  const text = refsToNames(md).split('\n').map(line => (isDividerLine(line) ? '···' : line)).join('\n');
  return fromMarkdown(pdfText(text), { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

/**
 * The text of a block of raw HTML, read a character at a time: whatever lies
 * between < and > is skipped, and no < or > is ever kept, so no tag, not even
 * one hidden inside another, can come out.
 */
export function htmlText(html: string): string {
  let out = '';
  let inTag = false;
  for (const ch of html) {
    if (ch === '<') inTag = true;
    else if (ch === '>') inTag = false;
    else if (!inTag) out += ch;
  }
  return out.trim();
}

/** True when a field has something to show. */
export const hasText = (md: string | null | undefined): md is string => !!md && md.trim() !== '';

// A line the editor uses as a divider (❦ lines are rewritten to this).
const ORNAMENT = /^···$/;

type Ctx = { s: PdfStyles; key: string };

function inline(nodes: PhrasingContent[], c: Ctx): ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${c.key}.${i}`;
    switch (n.type) {
      case 'text': return n.value;
      case 'strong': return <Text key={key} style={{ fontWeight: 600 }}>{inline(n.children, { ...c, key })}</Text>;
      case 'emphasis': return <Text key={key} style={{ fontStyle: 'italic' }}>{inline(n.children, { ...c, key })}</Text>;
      case 'delete': return <Text key={key} style={{ textDecoration: 'line-through' }}>{inline(n.children, { ...c, key })}</Text>;
      case 'inlineCode': return <Text key={key} style={c.s.code}>{n.value}</Text>;
      case 'break': return '\n';
      case 'link': case 'linkReference': return <Text key={key}>{inline(n.children, { ...c, key })}</Text>;
      case 'image': case 'imageReference': return n.alt ? `[${n.alt}]` : '';
      case 'html': return '';
      case 'footnoteReference': return '';
      default: return 'children' in n ? inline((n as { children: PhrasingContent[] }).children, { ...c, key }) : '';
    }
  });
}

/** The plain text of a node, for checks like "is this line an ornament?". */
function plain(n: Nodes): string {
  if ('value' in n && typeof n.value === 'string') return n.value;
  return 'children' in n ? (n.children as Nodes[]).map(plain).join('') : '';
}

function table(n: Table, c: Ctx): ReactNode {
  const cols = Math.max(1, ...n.children.map(r => r.children.length));
  // Wider columns for longer text, so a "Roll" column stays narrow.
  const weight = Array.from({ length: cols }, (_, i) => Math.min(40, Math.max(4, ...n.children.map(r => plain(r.children[i] ?? { type: 'text', value: '' }).length))));
  const total = weight.reduce((a, b) => a + b, 0);
  return (
    <View key={c.key} style={c.s.table}>
      {n.children.map((row, r) => (
        <View key={r} style={r > 0 && r % 2 === 0 ? c.s.trAlt : c.s.tr} wrap={false}>
          {Array.from({ length: cols }, (_, i) => (
            <Text key={i} style={[r === 0 ? c.s.th : c.s.td, { width: `${(weight[i] / total) * 100}%` }]}>
              {row.children[i] ? inline(row.children[i].children, { ...c, key: `${c.key}.${r}.${i}` }) : ''}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function blocks(nodes: RootContent[], c: Ctx, tight = false): ReactNode[] {
  return nodes.map((n, i) => block(n, { ...c, key: `${c.key}.${i}` }, tight, i === nodes.length - 1));
}

function block(n: RootContent, c: Ctx, tight: boolean, last: boolean): ReactNode {
  const { s, key } = c;
  switch (n.type) {
    case 'paragraph': {
      if (ORNAMENT.test(plain(n).trim())) return <Ornament key={key} s={s} />;
      return <Text key={key} style={tight || last ? {} : s.para}>{inline(n.children, c)}</Text>;
    }
    case 'heading': {
      const style = [s.mdH1, s.mdH1, s.mdH2, s.mdH3, s.mdH4, s.mdH4, s.mdH4][n.depth];
      return <Text key={key} style={style} minPresenceAhead={24}>{inline(n.children, c)}</Text>;
    }
    case 'list': {
      const start = n.start ?? 1;
      return (
        <View key={key} style={last ? {} : { marginBottom: 5 }}>
          {n.children.map((li, i) => (
            <View key={i} style={s.listItem}>
              <Text style={s.bullet}>{li.checked === true ? '[x]' : li.checked === false ? '[ ]' : n.ordered ? `${start + i}.` : '•'}</Text>
              <View style={s.listBody}>{blocks(li.children, { ...c, key: `${key}.${i}` }, !n.spread)}</View>
            </View>
          ))}
        </View>
      );
    }
    case 'blockquote': {
      // "> [!note] …" is the editor's callout.
      const first = n.children[0];
      const firstText = first?.type === 'paragraph' && first.children[0]?.type === 'text' ? first.children[0] : null;
      if (firstText && /^\[!note\]\s?/i.test(firstText.value)) {
        const rest = { ...first, children: [{ ...firstText, value: firstText.value.replace(/^\[!note\]\s?/i, '') }, ...(first as { children: PhrasingContent[] }).children.slice(1)] };
        return <View key={key} style={s.callout}>{blocks([rest as RootContent, ...n.children.slice(1)], c)}</View>;
      }
      return <View key={key} style={s.quote}>{blocks(n.children, c)}</View>;
    }
    case 'thematicBreak': return <View key={key} style={s.hr} />;
    case 'code': return <Text key={key} style={[s.code, s.para]}>{n.value}</Text>;
    case 'table': return table(n, c);
    case 'html': {
      const text = htmlText(n.value);
      return text ? <Text key={key} style={s.para}>{text}</Text> : null;
    }
    default:
      return 'children' in n ? <View key={key}>{blocks((n as Parents).children as RootContent[], c)}</View> : null;
  }
}

/** A divider: a short rule either side of a small diamond. */
export function Ornament({ s }: { s: PdfStyles }) {
  return (
    <View style={s.ornament}>
      <View style={s.ornamentRule} />
      <View style={s.ornamentDiamond} />
      <View style={s.ornamentRule} />
    </View>
  );
}

/** A Markdown field drawn as PDF blocks. */
export function Markdown({ md, s, style }: { md: string | null | undefined; s: PdfStyles; style?: Style }) {
  if (!hasText(md)) return null;
  const tree = parseMarkdown(md);
  return <View style={style}>{blocks(tree.children, { s, key: 'md' })}</View>;
}
