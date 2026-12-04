// Template: modules, as the DM wrote them. Each module, then its sheets, its
// parts and each part's scenes, with read-aloud boxes and handouts.

import type { Module, Scene, Submodule } from '../../database.types';
import { pick } from '../../campaignMarkdown';
import { parseLinkedIds } from '../../moduleStructure';
import { anchor } from '../context';
import { DmNotes, Entry, Facts, Field, Figure, ReadAloud } from '../primitives';
import type { BookSection } from './section';
import { byText, pictureOf, type PdfCtx } from './shared';

/** Modules in chapter order, then by title. */
export function modulesInOrder(modules: Module[]): Module[] {
  return [...modules].sort((a, b) =>
    (a.chapter ?? '').localeCompare(b.chapter ?? '', undefined, { numeric: true }) || byText<Module>(m => m.title)(a, b));
}

export const partsOf = (ctx: PdfCtx, moduleId: string): Submodule[] =>
  ctx.data.tables.submodules.filter(s => s.module_id === moduleId).sort((a, b) => a.sort_order - b.sort_order);

export const scenesOf = (ctx: PdfCtx, partId: string): Scene[] =>
  ctx.data.tables.scenes.filter(s => s.submodule_id === partId).sort((a, b) => a.sort_order - b.sort_order);

/** The handouts of a scene, as figures. */
export function Handouts({ ctx, sceneId }: { ctx: PdfCtx; sceneId: string }) {
  const rows = ctx.data.tables.handouts.filter(h => h.scene_id === sceneId).sort((a, b) => a.sort_order - b.sort_order);
  return <>{rows.map(h => <Figure key={h.id} ctx={ctx} picture={pictureOf(ctx, h.image_path)} caption={`Handout: ${h.title || 'untitled'}`} maxHeight={300} />)}</>;
}

/** One scene: its read-aloud box, the DM's text, its creatures and handouts. */
export function SceneEntry({ ctx, scene: sc, title, level = 4 }: { ctx: PdfCtx; scene: Scene; title?: string; level?: 3 | 4 }) {
  const { names } = ctx;
  return (
    <Entry ctx={ctx} id={anchor('scene', sc.id)} title={title ?? names.scene.get(sc.id)!} meta={[sc.scene_type]} level={level}>
      <Field ctx={ctx} md={sc.summary} />
      <ReadAloud ctx={ctx} md={sc.read_aloud} />
      <Field ctx={ctx} md={sc.content} />
      <Facts ctx={ctx} label="Creatures" items={pick(names.statblock, parseLinkedIds(sc.linked_monster_ids))} />
      <Handouts ctx={ctx} sceneId={sc.id} />
      <DmNotes ctx={ctx} md={sc.dm_notes} />
    </Entry>
  );
}

/** One part of a module and its scenes. */
export function PartEntry({ ctx, part: sub }: { ctx: PdfCtx; part: Submodule }) {
  const { names } = ctx;
  return (
    <Entry ctx={ctx} id={anchor('part', sub.id)} title={sub.title || 'Untitled part'} meta={[sub.submodule_type]} level={3}>
      <Field ctx={ctx} md={sub.summary} />
      <Field ctx={ctx} md={sub.content} />
      <Facts ctx={ctx} label="Encounters" items={pick(names.encounter, parseLinkedIds(sub.linked_encounter_ids))} />
      <Facts ctx={ctx} label="Creatures" items={pick(names.statblock, parseLinkedIds(sub.linked_monster_ids))} />
      <DmNotes ctx={ctx} md={sub.dm_notes} />
      {scenesOf(ctx, sub.id).map(sc => <SceneEntry key={sc.id} ctx={ctx} scene={sc} />)}
    </Entry>
  );
}

export const moduleTitle = (m: Module) => `${m.chapter ? `${m.chapter} · ` : ''}${m.title || 'Untitled module'}`;

/** One module, whole. */
export function ModuleEntry({ ctx, module: m }: { ctx: PdfCtx; module: Module }) {
  const { names, data } = ctx;
  const sheets = data.tables.module_sheets.filter(s => s.module_id === m.id).sort((a, b) => a.sort_order - b.sort_order);
  return (
    <Entry ctx={ctx} id={anchor('module', m.id)} title={moduleTitle(m)}
      meta={[m.status, m.node_role === 'start' ? 'opening mission' : m.node_role === 'boss' ? 'finale' : null,
        m.played_session ? `played in session ${m.played_session}` : null, m.faction_id ? names.faction.get(m.faction_id) : null]}>
      <Facts ctx={ctx} label="Needs first" items={data.tables.module_dependencies.filter(d => d.dependent_id === m.id).flatMap(d => pick(names.module, [d.prerequisite_id]))} />
      <Field ctx={ctx} label="Synopsis" md={m.synopsis} />
      <Field ctx={ctx} label="Encounters" md={m.encounters} />
      <Field ctx={ctx} label="Rewards" md={m.rewards} />
      <DmNotes ctx={ctx} md={m.dm_notes} />
      {sheets.map(sh => (
        <Entry key={sh.id} ctx={ctx} title={sh.title || 'Untitled sheet'} meta={[sh.sheet_type]} level={3} bookmark={false}>
          <Field ctx={ctx} md={sh.content} />
          <DmNotes ctx={ctx} md={sh.dm_notes} />
        </Entry>
      ))}
      {partsOf(ctx, m.id).map(sub => <PartEntry key={sub.id} ctx={ctx} part={sub} />)}
    </Entry>
  );
}

export const modulesSection: BookSection = {
  key: 'modules',
  count: data => data.tables.modules.length,
  toc: ctx => modulesInOrder(ctx.data.tables.modules).map(m => ({ id: anchor('module', m.id), label: moduleTitle(m) })),
  body: ctx => modulesInOrder(ctx.data.tables.modules).map(m => <ModuleEntry key={m.id} ctx={ctx} module={m} />),
};
