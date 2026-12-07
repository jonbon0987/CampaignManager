// The Prep tab of a session: what happened last time, and what this session
// plans to use. The plan is stored as links on the session record, so the
// agenda, threads, encounters and NPCs stay current as their records change.

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { useCampaign } from '../../context/CampaignContext';
import { useOpenRecord } from '../../context/NavigationContext';
import { SlashField } from '../ui/SlashField';
import { SearchableSelect, type SelectOption } from '../ui/SearchableSelect';
import { IconButton } from '../ui/IconButton';
import { HandoutGallery } from '../handouts/HandoutGallery';
import { useHandouts } from '../../hooks/useHandouts';
import { useThreadClock } from '../../hooks/useThreadClock';
import { ClockControl } from '../ui/ThreadClock';
import { clockOf } from '../../lib/threadClock';
import { ReadAloud } from '../ui/ReadAloudBlock';
import { PrepSheet } from './PrepSheet';
import { Button } from '../ui/Button';
import { limitFor } from '../../lib/fieldLimits';
import { clip, formatSessionDate, lastPlayed, planIds, plainText, prepDone, withPlanIds, PREP_PARTS, sessionName, type PrepPart } from '../../lib/sessionLifecycle';
import type { Module, Session, SessionPlan } from '../../lib/database.types';
import type { Tab } from '../../App';

const threadState = (h: { state: string | null; is_active: boolean }) => h.state ?? (h.is_active ? 'active' : 'resolved');

interface Linked { id: string; label: string; detail?: string; open?: () => void }

/** Modules being played come first in the scene picker, finished ones last. */
const MODULE_RANK: Record<Module['status'], number> = { active: 0, planned: 1, completed: 2 };
const STATUS_LABEL: Record<Module['status'], string> = { active: 'Active', planned: 'Planned', completed: 'Completed' };

function PlanList({ id, glyph, title, hint, items, options, addLabel, empty, onAdd, onRemove, children }: {
  id: PrepPart;
  glyph: string;
  title: string;
  hint?: string;
  items: Linked[];
  options: SelectOption[];
  addLabel: string;
  empty: string;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <section className="sp-part" id={`prep-${id}`}>
      <div className="cm-section-head">
        <span className="cm-section-title"><span className="sp-glyph">{glyph}</span> {title}</span>
        <div className="cm-section-rule" />
      </div>
      {hint && <p className="sp-hint">{hint}</p>}
      {items.length > 0 ? (
        <ul className="sp-list">
          {items.map(it => (
            <li key={it.id} className="sp-item">
              {it.open ? (
                <Button variant="link" className="sp-item-name" onClick={it.open}>{it.label}</Button>
              ) : <span className="sp-item-name">{it.label}</span>}
              {it.detail && <span className="sp-item-detail">{it.detail}</span>}
              <IconButton aria-label={`Remove ${it.label}`} title="Remove" onClick={() => onRemove(it.id)} style={{ width: 24, height: 24, marginLeft: 'auto' }}>
                <X size={13} />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : <p className="sp-empty">{empty}</p>}
      {children}
      {options.length > 0 && (
        <div className="sp-add">
          <SearchableSelect value={null} onChange={v => v && onAdd(v)} options={options} placeholder={addLabel} allowClear={false} searchPlaceholder="Search…" />
        </div>
      )}
    </section>
  );
}

export function SessionPrep({ session, sessions, plan, prepNotes, onPlan, onPrepNotes, onOpenSession }: {
  session: Session;
  sessions: Session[];
  plan: SessionPlan;
  prepNotes: string | null;
  onPlan: (plan: SessionPlan) => void;
  onPrepNotes: (notes: string | null) => void;
  onOpenSession: (id: string) => void;
}) {
  const { hooks, encounters, npcs, modules, submodules, scenes, loadModuleTree } = useCampaign();
  const openRecord = useOpenRecord();
  const open = (tab: Tab, id: string, kind?: string) => () => openRecord(tab, id, kind);
  const [sheetOpen, setSheetOpen] = useState(false);
  const moveClock = useThreadClock();

  // The agenda picks from every scene in the campaign, which the module
  // screens only load one branch at a time.
  useEffect(() => { void loadModuleTree().catch(() => {}); }, [loadModuleTree]);

  const last = lastPlayed(sessions, session.session_number);
  const done = prepDone({ plan, prep_notes: prepNotes });
  const ids = (part: Exclude<PrepPart, 'notes'>) => planIds(plan, part);
  const add = (part: Exclude<PrepPart, 'notes'>) => (id: string) => onPlan(withPlanIds(plan, part, [...ids(part), id]));
  const remove = (part: Exclude<PrepPart, 'notes'>) => (id: string) => onPlan(withPlanIds(plan, part, ids(part).filter(x => x !== id)));

  const sceneWhere = useMemo(() => {
    const where = new Map<string, { moduleId: string | null; path: string }>();
    for (const sc of scenes) {
      const sub = submodules.find(s => s.id === sc.submodule_id);
      const mod = sub ? modules.find(m => m.id === sub.module_id) : undefined;
      where.set(sc.id, { moduleId: mod?.id ?? null, path: [mod?.title, sub?.title].filter(Boolean).join(' › ') });
    }
    return where;
  }, [scenes, submodules, modules]);

  // Read-aloud text and handouts from the agenda's scenes, in agenda order.
  const agendaIds = ids('agenda');
  const { handouts } = useHandouts(agendaIds);
  const readAlouds = agendaIds.flatMap(id => scenes.filter(sc => sc.id === id && (sc.read_aloud?.trim() || handouts?.some(h => h.scene_id === id))));
  const pickedScenes: Linked[] = ids('agenda').flatMap(id => {
    const sc = scenes.find(s => s.id === id);
    if (!sc) return [];
    const where = sceneWhere.get(id);
    return [{ id, label: sc.title, detail: where?.path, open: where?.moduleId ? open('modules', where.moduleId, `submodule:${id}`) : undefined }];
  });
  const pickedThreads: Linked[] = ids('threads').flatMap(id => {
    const h = hooks.find(x => x.id === id);
    return h ? [{ id, label: h.title, detail: threadState(h), open: open('threads', id) }] : [];
  });
  const pickedEncounters: Linked[] = ids('encounters').flatMap(id => {
    const e = encounters.find(x => x.id === id);
    return e ? [{ id, label: e.name, detail: [e.difficulty, e.status].filter(Boolean).join(' · '), open: open('combat', id, 'encounter') }] : [];
  });
  const pickedNPCs: Linked[] = ids('npcs').flatMap(id => {
    const n = npcs.find(x => x.id === id);
    return n ? [{ id, label: n.name || 'Unnamed NPC', detail: n.role ?? undefined, open: open('cast', id) }] : [];
  });

  // Every live thread with a clock, fullest first, for "advance any clocks?".
  const clocks = hooks
    .filter(h => threadState(h) !== 'resolved' && clockOf(h))
    .sort((a, b) => (b.clock_filled ?? 0) / (b.clock_size ?? 1) - (a.clock_filled ?? 0) / (a.clock_size ?? 1));

  // Every scene not on the agenda, under its module and part in running order,
  // the modules being played first.
  const sceneOptions = useMemo(() => {
    const picked = new Set(planIds(plan, 'agenda'));
    const bySort = <T extends { sort_order: number }>(a: T, b: T) => a.sort_order - b.sort_order;
    const out: SelectOption[] = [];
    const listed = new Set<string>();
    for (const mod of [...modules].sort((a, b) => MODULE_RANK[a.status] - MODULE_RANK[b.status])) {
      const group = { id: mod.id, label: `${mod.chapter ? `${mod.chapter}. ` : ''}${mod.title || 'Untitled module'}`, note: STATUS_LABEL[mod.status] };
      for (const sub of submodules.filter(s => s.module_id === mod.id).sort(bySort)) {
        const subgroup = { id: sub.id, label: sub.title || 'Untitled part' };
        for (const sc of scenes.filter(s => s.submodule_id === sub.id).sort(bySort)) {
          listed.add(sc.id);
          if (!picked.has(sc.id)) out.push({ id: sc.id, label: sc.title || 'Untitled scene', group, subgroup });
        }
      }
    }
    // A scene whose part or module isn't loaded still has to be pickable.
    for (const sc of scenes) {
      if (!listed.has(sc.id) && !picked.has(sc.id)) out.push({ id: sc.id, label: sc.title || 'Untitled scene', group: { id: '__other', label: 'Other scenes' } });
    }
    return out;
  }, [plan, modules, submodules, scenes]);
  const threadOptions = hooks
    .filter(h => threadState(h) !== 'resolved' && !ids('threads').includes(h.id))
    .map(h => ({ id: h.id, label: h.title, detail: threadState(h) }));
  const encounterOptions = encounters
    .filter(e => e.status !== 'completed' && !ids('encounters').includes(e.id))
    .map(e => ({ id: e.id, label: e.name, detail: [e.difficulty, e.status].filter(Boolean).join(' · ') }));
  const npcOptions = npcs
    .filter(n => n.name && !ids('npcs').includes(n.id))
    .map(n => ({ id: n.id, label: n.name, detail: n.role ?? undefined }));

  // NPCs named in the picked scenes and threads, not yet on the list.
  const suggested = useMemo(() => {
    const text = [
      ...ids('agenda').map(id => scenes.find(s => s.id === id)).flatMap(s => [s?.title, s?.summary, s?.content]),
      ...ids('threads').map(id => hooks.find(h => h.id === id)).flatMap(h => [h?.title, h?.description]),
    ].filter(Boolean).join('\n').toLowerCase();
    if (!text) return [];
    return npcs.filter(n => n.name.length >= 3 && !ids('npcs').includes(n.id) && text.includes(n.name.toLowerCase())).slice(0, 5);
  // `ids` reads `plan`
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, scenes, hooks, npcs]);

  return (
    <div className="sp">
      <div className="sp-top">
        <nav className="sp-progress" aria-label="Prep progress">
          <span className="sp-progress-count">{Object.values(done).filter(Boolean).length} of {PREP_PARTS.length} ready</span>
          {PREP_PARTS.map(p => (
            <a key={p.id} href={`#prep-${p.id}`} className={`sp-progress-part${done[p.id] ? ' is-done' : ''}`}
              onClick={e => { e.preventDefault(); document.getElementById(`prep-${p.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <span aria-hidden>{done[p.id] ? '✓' : '○'}</span> {p.label}
            </a>
          ))}
        </nav>
        <Button size="xs" variant="secondary" onClick={() => setSheetOpen(true)}>Print prep sheet</Button>
      </div>
      {sheetOpen && <PrepSheet session={session} sessions={sessions} plan={plan} prepNotes={prepNotes} onClose={() => setSheetOpen(false)} />}

      <section className="sp-part">
        <div className="cm-section-head">
          <span className="cm-section-title"><span className="sp-glyph">✧</span> Last time</span>
          <div className="cm-section-rule" />
        </div>
        {last ? (
          <div className="sp-last">
            <div className="sp-last-head">
              <Button variant="link" onClick={() => onOpenSession(last.id)}>{sessionName(last)}</Button>
              {last.session_date && <span className="sp-item-detail">{formatSessionDate(last.session_date)}</span>}
            </div>
            {last.summary
              ? <p className="sp-last-body">{clip(plainText(last.summary), 420)}</p>
              : <p className="sp-empty">No recap written for that session.</p>}
            {last.play?.stopped?.trim() && (
              <div className="sp-last-open">
                <div className="sp-last-label">Where you stopped</div>
                <p className="sp-last-body">{last.play.stopped}</p>
              </div>
            )}
            {last.hooks_notes && (
              <div className="sp-last-open">
                <div className="sp-last-label">Left open</div>
                <p className="sp-last-body">{clip(plainText(last.hooks_notes), 300)}</p>
              </div>
            )}
          </div>
        ) : <p className="sp-empty">This is the first session.</p>}
      </section>

      <PlanList id="agenda" glyph="◇" title="Agenda" hint="The scenes you expect to run, in order."
        items={pickedScenes} options={sceneOptions} addLabel="+ Add a scene" onAdd={add('agenda')} onRemove={remove('agenda')}
        empty={scenes.length ? 'No scenes picked yet.' : 'No scenes yet. Add some to a module first.'} />

      {readAlouds.length > 0 && (
        <section className="sp-part">
          <div className="cm-section-head">
            <span className="cm-section-title"><span className="sp-glyph" aria-hidden>❧</span> Read aloud and handouts</span>
            <div className="cm-section-rule" />
          </div>
          <p className="sp-hint">From the agenda’s scenes. Play shows them when you reach each scene.</p>
          {readAlouds.map(sc => {
            const own = handouts?.filter(h => h.scene_id === sc.id) ?? [];
            return (
              <details key={sc.id} className="sp-ra">
                <summary>{sc.title || 'Untitled scene'}{own.length > 0 && <span className="sp-item-detail"> · {own.length} handout{own.length === 1 ? '' : 's'}</span>}</summary>
                {sc.read_aloud?.trim() && <ReadAloud text={sc.read_aloud} />}
                {own.length > 0 && <HandoutGallery handouts={own} />}
              </details>
            );
          })}
        </section>
      )}

      <PlanList id="threads" glyph="❂" title="Threads to dangle"
        items={pickedThreads} options={threadOptions} addLabel="+ Add a thread" onAdd={add('threads')} onRemove={remove('threads')}
        empty="No threads picked yet." />

      {clocks.length > 0 && (
        <section className="sp-part" id="prep-clocks">
          <div className="cm-section-head">
            <span className="cm-section-title"><span className="sp-glyph">✧</span> Clocks</span>
            <div className="cm-section-rule" />
          </div>
          <p className="sp-hint">The world moves between sessions. Advance any clocks? A full one wakes its thread.</p>
          {clocks.map(h => {
            const c = clockOf(h)!;
            return (
              <div key={h.id} className="sp-clock">
                <span className="sp-clock-text">
                  <Button variant="link" className="sp-item-name" onClick={open('threads', h.id)}>{h.title || 'Untitled thread'}</Button>
                  {c.label && <span className="sp-clock-label">{c.label}</span>}
                </span>
                <ClockControl size={c.size} filled={c.filled} name={`Clock on ${h.title || 'this thread'}`} onChange={n => void moveClock(h, n)} />
              </div>
            );
          })}
        </section>
      )}

      <PlanList id="encounters" glyph="⚔" title="Encounters"
        items={pickedEncounters} options={encounterOptions} addLabel="+ Add an encounter" onAdd={add('encounters')} onRemove={remove('encounters')}
        empty={encounters.length ? 'No encounters picked yet.' : 'No encounters yet. Build one in Encounters.'} />

      <PlanList id="npcs" glyph="❦" title="Likely NPCs"
        items={pickedNPCs} options={npcOptions} addLabel="+ Add an NPC" onAdd={add('npcs')} onRemove={remove('npcs')}
        empty="No NPCs picked yet.">
        {suggested.length > 0 && (
          <div className="sp-suggest">
            <span className="sp-hint">Named in your agenda and threads:</span>
            <div className="cm-chip-list">
              {suggested.map(n => (
                // eslint-disable-next-line no-restricted-syntax -- a chip, styled by .cm-chip
                <button key={n.id} type="button" className="cm-chip" onClick={() => add('npcs')(n.id)}>
                  <span className="cm-chip-glyph">+</span>{n.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </PlanList>

      <section className="sp-part" id="prep-notes">
        <div className="cm-section-head">
          <span className="cm-section-title"><span className="sp-glyph">❧</span> Prep notes</span>
          <div className="cm-section-rule" />
        </div>
        <SlashField
          value={prepNotes ?? ''}
          onChange={v => onPrepNotes(v || null)}
          placeholder="Reminders, NPC motivations, secrets to reveal, what to have open…"
          minHeight="160px"
          maxLength={limitFor('sessions', 'prep_notes')}
        />
      </section>
    </div>
  );
}
