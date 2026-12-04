// The building blocks every PDF template is made of: pages with a running
// head, part openers, entry headings, labelled fields, read-aloud boxes, DM
// notes, pictures and the contents page.

import type { ReactNode } from 'react';
import { Image, Link, Page, Text, View } from '@react-pdf/renderer';
import type { Style } from '@react-pdf/stylesheet';
import { Markdown, Ornament, hasText, pdfText } from './markdown';
import type { PdfCtx, PdfPicture } from './context';

type Part = string | number | null | undefined | false;

/**
 * An entry in the PDF's bookmarks (the reader's outline), nested under the
 * bookmarked element around it. react-pdf supports this on a View but its
 * types only declare it on a Page, so it's spread on as a plain prop.
 */
export const bookmarkProp = (title: string | null | undefined) =>
  (title ? { bookmark: { title: pdfText(title), fit: true } } : {}) as object;

/** Joins facts with middots, leaving blanks out: "Wizard 5 · AC 15". */
export const facts = (parts: Part[]) =>
  parts.filter(p => p !== null && p !== undefined && p !== false && String(p).trim() !== '').map(p => pdfText(String(p))).join(' · ');

/**
 * Marks where a record lands, so the contents page can give its page number
 * and links can jump to it. Draws nothing.
 */
export function Anchor({ ctx, id }: { ctx: PdfCtx; id: string }) {
  // react-pdf calls this for each page the anchor lands on while the text
  // flows, ending with the page it stays on, so the last call is the one to keep.
  return <View id={id} render={({ pageNumber }) => { ctx.found.set(id, pageNumber); return null; }} />;
}

/** A page of the book with its running head and page number; content flows onto as many pages as it needs. */
export function BookPage({ ctx, section, children, bookmark }: { ctx: PdfCtx; section: string; children: ReactNode; bookmark?: string }) {
  const { s } = ctx;
  return (
    <Page size="LETTER" style={s.page} bookmark={bookmark ? { title: pdfText(bookmark), fit: true } : undefined}>
      <View style={s.runHead} fixed>
        <Text>{pdfText(ctx.title)}</Text>
        <Text>{pdfText(section)}</Text>
      </View>
      {children}
      <Text style={s.runFoot} fixed render={({ pageNumber }) => String(pageNumber)} />
    </Page>
  );
}

/** The opening of a part: "Part 3 / Cast", a rule and a line about what's in it. */
export function PartOpener({ ctx, id, eyebrow, title, intro }: { ctx: PdfCtx; id: string; eyebrow?: string; title: string; intro?: string | null }) {
  const { s } = ctx;
  return (
    <View wrap={false} minPresenceAhead={80}>
      <Anchor ctx={ctx} id={id} />
      {eyebrow && <Text style={s.eyebrow}>{pdfText(eyebrow)}</Text>}
      <Text style={s.partTitle}>{pdfText(title)}</Text>
      <View style={s.partRule} />
      {intro ? <Text style={s.partIntro}>{pdfText(intro)}</Text> : <View style={{ height: 8 }} />}
    </View>
  );
}

/**
 * An empty mark before a heading. react-pdf moves a heading to the next page
 * for its minPresenceAhead only when something comes before it in its own box,
 * so a heading that opens its box would otherwise stay alone at a page's foot.
 */
const BreakBefore = () => <View />;

/** One record: its heading (and portrait) kept together, then its body. */
export function Entry({ ctx, id, title, meta, picture, level = 2, bookmark = true, rule = level === 2, children }: {
  ctx: PdfCtx; id?: string; title: string; meta?: Part[] | string; picture?: PdfPicture | null; level?: 2 | 3 | 4;
  /** Add it to the PDF's bookmarks. */
  bookmark?: boolean;
  /** Close it with a thin rule (level 2 entries do, by default). */
  rule?: boolean;
  children?: ReactNode;
}) {
  const { s } = ctx;
  const metaLine = Array.isArray(meta) ? facts(meta) : meta ? pdfText(meta) : '';
  const heading = level === 2 ? s.h2 : level === 3 ? s.h3 : s.h4;
  // How much must fit below a heading for it to stay on this page. A heading
  // that may be followed straight away by a scene's heading needs room for
  // that one too (about 35pt, plus its own 60), or it is left alone at the foot.
  const keep = level === 4 ? 60 : 100;
  return (
    <View style={level === 2 ? (rule ? s.entry : s.entryOpen) : level === 3 ? s.entry3 : s.entry4} {...bookmarkProp(bookmark ? title : null)}>
      <BreakBefore />
      <View style={s.entryHead} wrap={false} minPresenceAhead={keep}>
        <View style={s.entryHeadText}>
          {id && <Anchor ctx={ctx} id={id} />}
          <Text style={heading}>{pdfText(title)}</Text>
          {metaLine !== '' && <Text style={s.meta}>{metaLine}</Text>}
        </View>
        {picture && <Image src={picture.src} style={s.portrait} />}
      </View>
      {children}
      {rule && <View style={s.divider} />}
    </View>
  );
}

/** A labelled Markdown field, left out when it's empty. */
export function Field({ ctx, label, md }: { ctx: PdfCtx; label?: string; md: string | null | undefined }) {
  const { s } = ctx;
  if (!hasText(md)) return null;
  return (
    <View style={s.field}>
      {label && <><BreakBefore /><Text style={s.label} minPresenceAhead={30}>{pdfText(label)}</Text></>}
      <Markdown md={md} s={s} />
    </View>
  );
}

/** Boxed text the DM reads to the table. */
export function ReadAloud({ ctx, md }: { ctx: PdfCtx; md: string | null | undefined }) {
  if (!hasText(md)) return null;
  return <View style={ctx.s.readAloud}><Markdown md={md} s={ctx.s} /></View>;
}

/** A shaded sidebar with a heading, for notes that sit beside the main text. */
export function Sidebar({ ctx, title, children }: { ctx: PdfCtx; title: string; children: ReactNode }) {
  const { s } = ctx;
  return (
    <View style={s.sidebar}>
      <BreakBefore />
      <Text style={[s.h4, { marginTop: 0 }]} minPresenceAhead={40}>{pdfText(title)}</Text>
      {children}
    </View>
  );
}

/** The DM's private notes, in a dashed box. Left out when the book is made without them. */
export function DmNotes({ ctx, md, label = 'DM notes' }: { ctx: PdfCtx; md: string | null | undefined; label?: string }) {
  const { s } = ctx;
  if (!ctx.options.dmNotes || !hasText(md)) return null;
  return (
    <View style={s.dmBox}>
      <Text style={s.label}>{pdfText(label)}</Text>
      <Markdown md={md} s={s} />
    </View>
  );
}

/** "Members: Ana, Bo and Cy" on one line, left out when there are none. */
export function Facts({ ctx, label, items, style }: { ctx: PdfCtx; label: string; items: string[]; style?: Style }) {
  const { s } = ctx;
  const list = items.filter(Boolean);
  if (list.length === 0) return null;
  return (
    <Text style={[s.facts, style ?? {}]}>
      <Text style={s.inlineLabel}>{pdfText(label)}. </Text>
      {pdfText(list.join(', '))}
    </Text>
  );
}

/** A bulleted list of short lines. */
export function Bullets({ ctx, label, items }: { ctx: PdfCtx; label?: string; items: string[] }) {
  const { s } = ctx;
  if (items.length === 0) return null;
  const item = (t: string, i: number) => (
    <View key={i} style={s.listItem} wrap={false}>
      <Text style={s.bullet}>•</Text>
      <Text style={s.listBody}>{pdfText(t)}</Text>
    </View>
  );
  // The label and the first item go to a page together, so a label is never left at a page's foot.
  return (
    <View style={s.field}>
      <View wrap={false}>
        {label && <Text style={s.label}>{pdfText(label)}</Text>}
        {item(items[0], 0)}
      </View>
      {items.slice(1).map((t, i) => item(t, i + 1))}
    </View>
  );
}

const PAGE_WIDTH = 612 - 2 * 58;

/** A picture across the text column (a map or a handout), with a caption. */
export function Figure({ ctx, picture, caption, maxHeight = 320 }: { ctx: PdfCtx; picture: PdfPicture | null | undefined; caption?: string; maxHeight?: number }) {
  const { s } = ctx;
  if (!picture) return null;
  const scale = Math.min(PAGE_WIDTH / picture.width, maxHeight / picture.height, 1.5);
  return (
    <View style={s.figure} wrap={false}>
      <Image src={picture.src} style={{ width: picture.width * scale, height: picture.height * scale }} />
      {caption && <Text style={s.caption}>{pdfText(caption)}</Text>}
    </View>
  );
}

/** A thread clock as a row of boxes: "■■■□□□ The ritual completes". */
export function Clock({ ctx, filled, size, label }: { ctx: PdfCtx; filled: number; size: number; label?: string | null }) {
  const { s } = ctx;
  return (
    <View style={s.clockRow} wrap={false}>
      {Array.from({ length: size }, (_, i) => <View key={i} style={i < filled ? s.clockFilled : s.clockBox} />)}
      <Text style={[s.meta, { marginLeft: 4 }]}>{facts([`${filled} of ${size}`, label])}</Text>
    </View>
  );
}

export interface TocEntry { id: string; label: string; sub?: boolean }

/** The contents page: each part and its page, linked. */
export function Contents({ ctx, entries }: { ctx: PdfCtx; entries: TocEntry[] }) {
  const { s } = ctx;
  return (
    <BookPage ctx={ctx} section="Contents">
      <Text style={s.tocTitle}>Contents</Text>
      <View style={{ height: 16 }} />
      {entries.map(e => (
        <Link key={e.id} src={`#${e.id}`} style={e.sub ? s.tocSub : s.tocRow}>
          <Text>{pdfText(e.label)}</Text>
          <View style={s.tocLeader} />
          <Text style={s.tocNum}>{ctx.pages.get(e.id) ?? ''}</Text>
        </Link>
      ))}
    </BookPage>
  );
}

/** The cover: title, ornament, subtitle lines and a short blurb. */
export function Cover({ ctx, eyebrow, title, lines, blurb, foot }: {
  ctx: PdfCtx; eyebrow: string; title: string; lines: string[]; blurb?: string | null; foot?: string;
}) {
  const { s } = ctx;
  return (
    <Page size="LETTER" style={[s.page, { paddingTop: 72, paddingBottom: 48 }]}>
      <View style={s.coverFrame} fixed />
      <View style={s.coverFrameInner} fixed />
      <View style={s.coverBody}>
        <Text style={s.coverEyebrow}>{pdfText(eyebrow)}</Text>
        <Text style={s.coverTitle}>{pdfText(title)}</Text>
        <View style={s.coverRule}><Ornament s={s} /></View>
        {lines.filter(Boolean).map((l, i) => <Text key={i} style={s.coverSub}>{pdfText(l)}</Text>)}
        {hasText(blurb) && <View style={s.coverBlurb}><Markdown md={blurb} s={s} /></View>}
      </View>
      {foot && <Text style={s.coverFoot}>{pdfText(foot)}</Text>}
    </Page>
  );
}
