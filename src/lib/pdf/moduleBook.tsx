// The "adventure module" PDF: the chosen modules laid out the way a published
// adventure is, to run at the table. An introduction (background, overview,
// hooks, running it), a chapter per module with numbered scenes, read-aloud
// boxes and encounters where they happen, then appendices of the NPCs, places
// and stat blocks the chapters use. The assistant's plan supplies the
// connecting text; without one the book is drawn from the records alone.

import { Document, Text, View } from '@react-pdf/renderer';
import type { Encounter, Module, Scene } from '../database.types';
import type { ModuleBookPlan, ScenePlan } from '../moduleBookPlan';
import { parseLinkedIds } from '../moduleStructure';
import { localToday } from '../sessionLifecycle';
import { anchor, type PdfCtx } from './context';
import { Markdown, hasText, pdfText } from './markdown';
import {
  BookPage, Bullets, Contents, Cover, DmNotes, Entry, Facts, Field, Figure, PartOpener, ReadAloud, Sidebar, type TocEntry,
} from './primitives';
import { appendixOf, scenesOfModule, type Appendix, type ModuleScope } from './moduleScope';
import { NpcEntry } from './templates/cast';
import { PlaceEntry } from './templates/places';
import { StatBlock } from './templates/bestiary';
import { combatantLines } from './templates/encounters';
import { pictureOf } from './templates/shared';

const APPENDIX_LETTERS = 'ABCDEFG';

interface Book {
  ctx: PdfCtx;
  scope: ModuleScope;
  plan: ModuleBookPlan;
  appendix: Appendix;
  /** Appendix letters by what they hold, for "see Appendix B". */
  letters: Partial<Record<'npcs' | 'places' | 'statblocks' | 'handouts', string>>;
}

/** "For 4 characters of level 5", from the active party. */
export function partyLine(ctx: PdfCtx): string | null {
  const active = ctx.data.tables.player_characters.filter(p => p.is_active);
  if (active.length === 0) return null;
  const levels = active.map(p => p.level).filter((l): l is number => !!l);
  const avg = levels.length ? Math.round(levels.reduce((a, b) => a + b, 0) / levels.length) : null;
  return `For ${active.length} character${active.length === 1 ? '' : 's'}${avg ? ` of level ${avg}` : ''}`;
}

/** The book's title: the assistant's, else the one module's, else the campaign's. */
export function bookTitle(ctx: PdfCtx, scope: ModuleScope, plan: ModuleBookPlan): string {
  if (plan.title) return plan.title;
  if (scope.modules.length === 1) return scope.modules[0].title || 'Untitled module';
  return ctx.data.campaign.title?.trim() || ctx.data.campaign.name || 'Adventure';
}

const see = (letter: string | undefined) => (letter ? ` (Appendix ${letter})` : '');

// --------------- introduction ---------------

function Introduction({ book }: { book: Book }) {
  const { ctx, scope, plan } = book;
  const { names } = ctx;
  const party = ctx.data.tables.player_characters.filter(p => p.is_active);
  const overview = plan.overview || scope.modules.map(m => `**${m.title || 'Untitled module'}.** ${m.synopsis?.trim() || ''}`).join('\n\n');
  const hooks = plan.hooks.length
    ? plan.hooks
    : scope.threads.map(h => ({ title: h.title, text: h.player_text?.trim() || h.description?.trim() || '' })).filter(h => h.text);
  return (
    <BookPage ctx={ctx} section="Introduction" bookmark="Introduction">
      <PartOpener ctx={ctx} id="intro" eyebrow="Introduction" title={bookTitle(ctx, scope, plan)} intro={plan.tagline || null} />
      {hasText(plan.background || ctx.data.campaign.plot_summary) && (
        <Entry ctx={ctx} id="intro-background" title="Adventure background">
          <Field ctx={ctx} md={plan.background || ctx.data.campaign.plot_summary} />
        </Entry>
      )}
      {hasText(overview) && (
        <Entry ctx={ctx} id="intro-overview" title="Adventure overview"><Field ctx={ctx} md={overview} /></Entry>
      )}
      {hooks.length > 0 && (
        <Entry ctx={ctx} id="intro-hooks" title="Adventure hooks">
          {hooks.map((h, i) => (
            <View key={i} style={{ marginTop: 6 }} wrap={false}>
              <Text style={ctx.s.h4}>{pdfText(h.title || `Hook ${i + 1}`)}</Text>
              <Markdown md={h.text} s={ctx.s} />
            </View>
          ))}
        </Entry>
      )}
      {hasText(plan.running) && (
        <Entry ctx={ctx} id="intro-running" title="Running the adventure"><Field ctx={ctx} md={plan.running} /></Entry>
      )}
      {party.length > 0 && (
        <Entry ctx={ctx} id="intro-party" title="The party">
          <Bullets ctx={ctx} items={party.map(p => `${names.pc.get(p.id)}: ${[p.race, p.class, p.level ? `level ${p.level}` : null].filter(Boolean).join(' ')}${p.player_name ? ` (${p.player_name})` : ''}`)} />
        </Entry>
      )}
    </BookPage>
  );
}

// --------------- chapters ---------------

function EncounterBox({ book, encounter: e }: { book: Book; encounter: Encounter }) {
  const { ctx } = book;
  return (
    <Sidebar ctx={ctx} title={`Encounter: ${e.name || 'Untitled'}`}>
      <Text style={ctx.s.meta}>{pdfText([e.difficulty, e.environment].filter(Boolean).join(' · '))}</Text>
      <Bullets ctx={ctx} items={combatantLines(ctx, e).map(l => `${l}${see(book.letters.statblocks)}`)} />
      <Markdown md={e.description} s={ctx.s} />
      <DmNotes ctx={ctx} md={e.dm_notes} />
    </Sidebar>
  );
}

function ChapterScene({ book, scene: sc, number, plan }: { book: Book; scene: Scene; number: string; plan: ScenePlan | undefined }) {
  const { ctx } = book;
  const { names } = ctx;
  const encounters = (plan?.encounter_ids ?? []).flatMap(id => ctx.data.tables.encounters.find(e => e.id === id) ?? []);
  const npcs = [...ctx.data.tables.npcs, ...ctx.data.canon.npcs];
  return (
    <Entry ctx={ctx} id={anchor('scene', sc.id)} title={`${number} ${names.scene.get(sc.id)}`} level={3}
      meta={[sc.scene_type, plan?.location_id ? names.place.get(plan.location_id) : null]}>
      {hasText(plan?.lead_in) && <Markdown md={plan.lead_in} s={ctx.s} style={{ marginBottom: 2 }} />}
      <ReadAloud ctx={ctx} md={sc.read_aloud} />
      <Field ctx={ctx} md={sc.summary} />
      <Field ctx={ctx} md={sc.content} />
      {encounters.map(e => <EncounterBox key={e.id} book={book} encounter={e} />)}
      <Facts ctx={ctx} label="Who’s here" items={(plan?.npc_ids ?? []).map(id => {
        const n = npcs.find(x => x.id === id);
        return n ? `${names.npc.get(id)}${n.role ? `, ${n.role}` : ''}` : '';
      })} />
      {encounters.length === 0 && (
        <Facts ctx={ctx} label={`Creatures${see(book.letters.statblocks)}`} items={parseLinkedIds(sc.linked_monster_ids).flatMap(id => names.statblock.get(id) ?? [])} />
      )}
      {ctx.data.tables.handouts.filter(h => h.scene_id === sc.id).sort((a, b) => a.sort_order - b.sort_order).map(h => (
        <Figure key={h.id} ctx={ctx} picture={pictureOf(ctx, h.image_path)} caption={`Handout: ${h.title || 'untitled'}`} maxHeight={260} />
      ))}
      <DmNotes ctx={ctx} md={sc.dm_notes} />
    </Entry>
  );
}

function Chapter({ book, module: m, number }: { book: Book; module: Module; number: number }) {
  const { ctx, scope, plan } = book;
  const chapterPlan = plan.chapters.find(c => c.module_id === m.id);
  const scenePlans = new Map((chapterPlan?.scenes ?? []).map(s => [s.scene_id, s]));
  const scenes = scenesOfModule(scope, m.id);
  const npcIds = [...new Set(scenes.flatMap(s => scenePlans.get(s.id)?.npc_ids ?? []))];
  const placeIds = [...new Set(scenes.flatMap(s => scenePlans.get(s.id)?.location_id ?? []))];
  const sheets = ctx.data.tables.module_sheets.filter(s => s.module_id === m.id).sort((a, b) => a.sort_order - b.sort_order);
  let sceneNo = 0;
  const label = `Chapter ${number}`;
  return (
    <BookPage ctx={ctx} section={label} bookmark={`${label}: ${m.title || 'Untitled module'}`}>
      <PartOpener ctx={ctx} id={anchor('chapter', m.id)} eyebrow={label} title={m.title || 'Untitled module'} />
      <Markdown md={chapterPlan?.intro || m.synopsis} s={ctx.s} />
      {(npcIds.length > 0 || placeIds.length > 0 || (chapterPlan?.intro && hasText(m.synopsis))) && (
        <Sidebar ctx={ctx} title="At a glance">
          {chapterPlan?.intro && hasText(m.synopsis) && <Markdown md={m.synopsis} s={ctx.s} />}
          <Facts ctx={ctx} label={`Key people${see(book.letters.npcs)}`} items={npcIds.map(id => ctx.names.npc.get(id) ?? '')} />
          <Facts ctx={ctx} label={`Places${see(book.letters.places)}`} items={placeIds.map(id => ctx.names.place.get(id) ?? '')} />
        </Sidebar>
      )}
      <Field ctx={ctx} label="Encounters" md={m.encounters} />
      <DmNotes ctx={ctx} md={m.dm_notes} />
      {(scope.parts.get(m.id) ?? []).map(p => (
        <Entry key={p.id} ctx={ctx} id={anchor('part', p.id)} title={p.title || 'Untitled part'} meta={[p.submodule_type]} rule={false}>
          <Field ctx={ctx} md={p.summary} />
          <Field ctx={ctx} md={p.content} />
          <DmNotes ctx={ctx} md={p.dm_notes} />
          {(scope.scenes.get(p.id) ?? []).map(sc => (
            <ChapterScene key={sc.id} book={book} scene={sc} number={`${number}.${++sceneNo}`} plan={scenePlans.get(sc.id)} />
          ))}
        </Entry>
      ))}
      {sheets.map(sh => (
        <Entry key={sh.id} ctx={ctx} title={sh.title || 'Untitled sheet'} meta={[sh.sheet_type]} level={3} bookmark={false}>
          <Field ctx={ctx} md={sh.content} />
          <DmNotes ctx={ctx} md={sh.dm_notes} />
        </Entry>
      ))}
      {hasText(m.rewards) && <Entry ctx={ctx} title="Treasure and rewards" bookmark={false} rule={false}><Field ctx={ctx} md={m.rewards} /></Entry>}
      {hasText(chapterPlan?.outro) && <Entry ctx={ctx} title="Concluding the chapter" bookmark={false} rule={false}><Field ctx={ctx} md={chapterPlan.outro} /></Entry>}
    </BookPage>
  );
}

// --------------- the book ---------------

/** The parts of the book after the chapters, in order, with their letters. */
function appendices(book: Omit<Book, 'letters'>) {
  const { ctx, appendix } = book;
  const npcs = [...ctx.data.tables.npcs, ...ctx.data.canon.npcs];
  const places = [...ctx.data.tables.locations, ...ctx.data.canon.locations];
  const sceneIds = new Set([...book.scope.scenes.values()].flat().map(s => s.id));
  const handouts = ctx.data.tables.handouts.filter(h => h.scene_id && sceneIds.has(h.scene_id) && ctx.pictures.has(h.image_path));
  const parts = [
    { key: 'npcs' as const, title: 'Characters', count: appendix.npcs.length,
      body: () => appendix.npcs.flatMap(id => npcs.find(n => n.id === id) ?? []).map(n => <NpcEntry key={n.id} ctx={ctx} npc={n} brief />) },
    { key: 'places' as const, title: 'Places', count: appendix.places.length,
      body: () => appendix.places.flatMap(id => places.find(l => l.id === id) ?? []).map(l => <PlaceEntry key={l.id} ctx={ctx} place={l} brief />) },
    { key: 'statblocks' as const, title: 'Creatures', count: appendix.statblocks.length,
      body: () => appendix.statblocks.flatMap(id => ctx.data.tables.monster_statblocks.find(m => m.id === id) ?? []).map(m => <StatBlock key={m.id} ctx={ctx} statblock={m} />) },
    { key: 'handouts' as const, title: 'Handouts', count: handouts.length,
      body: () => handouts.map((h, i) => (
        <View key={h.id} break={i > 0}>
          <Text style={ctx.s.h3}>{pdfText(h.title || 'Untitled handout')}</Text>
          <Figure ctx={ctx} picture={pictureOf(ctx, h.image_path)} maxHeight={560} />
        </View>
      )) },
  ].filter(a => a.count > 0);
  return parts.map((a, i) => ({ ...a, letter: APPENDIX_LETTERS[i] }));
}

export function ModuleBook({ ctx, scope, plan }: { ctx: PdfCtx; scope: ModuleScope; plan: ModuleBookPlan }) {
  const base = { ctx, scope, plan, appendix: appendixOf(ctx.data, scope, plan) };
  const apps = appendices(base);
  const book: Book = { ...base, letters: Object.fromEntries(apps.map(a => [a.key, a.letter])) };
  const title = bookTitle(ctx, scope, plan);
  const campaignTitle = ctx.data.campaign.title?.trim() || ctx.data.campaign.name;

  const toc: TocEntry[] = [
    { id: 'intro', label: 'Introduction' },
    ...scope.modules.map((m, i) => ({ id: anchor('chapter', m.id), label: `Chapter ${i + 1}: ${m.title || 'Untitled module'}` })),
    ...(hasText(plan.conclusion) ? [{ id: 'conclusion', label: 'Conclusion' }] : []),
    ...apps.map(a => ({ id: `appendix-${a.key}`, label: `Appendix ${a.letter}: ${a.title}` })),
  ];

  return (
    <Document title={pdfText(title)} subject={pdfText(`An adventure from ${campaignTitle}`)} creator="Campaign Manager" producer="Campaign Manager">
      <Cover ctx={ctx} eyebrow="An adventure module" title={title}
        lines={[plan.tagline, partyLine(ctx) ?? '', ctx.data.world ? `Set in ${ctx.data.world.name}` : ''].filter(Boolean)}
        foot={`From the campaign ${campaignTitle} · ${localToday(new Date(ctx.data.exportedAt))}`} />
      <Contents ctx={ctx} entries={toc} />
      <Introduction book={book} />
      {scope.modules.map((m, i) => <Chapter key={m.id} book={book} module={m} number={i + 1} />)}
      {hasText(plan.conclusion) && (
        <BookPage ctx={ctx} section="Conclusion" bookmark="Conclusion">
          <PartOpener ctx={ctx} id="conclusion" eyebrow="Conclusion" title="Concluding the adventure" />
          <Markdown md={plan.conclusion} s={ctx.s} />
        </BookPage>
      )}
      {apps.map(a => (
        <BookPage key={a.key} ctx={ctx} section={`Appendix ${a.letter}`} bookmark={`Appendix ${a.letter}: ${a.title}`}>
          <PartOpener ctx={ctx} id={`appendix-${a.key}`} eyebrow={`Appendix ${a.letter}`} title={a.title} />
          {a.body()}
        </BookPage>
      ))}
    </Document>
  );
}

