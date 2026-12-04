// Template: the story threads by state (active, seeds, gone cold, resolved),
// with their clocks, and the Inbox of loose ideas.

import type { Hook } from '../../database.types';
import { pick, THREAD_STATES, threadState } from '../../campaignMarkdown';
import { clockOf } from '../../threadClock';
import { refsToNames } from '../../slashMarkdown';
import { anchor } from '../context';
import { Bullets, Clock, DmNotes, Entry, Facts, Field } from '../primitives';
import type { BookSection } from './section';
import { byText, historyLines, type PdfCtx } from './shared';

/** One thread. */
export function ThreadEntry({ ctx, hook: h, level = 3 }: { ctx: PdfCtx; hook: Hook; level?: 2 | 3 }) {
  const { names } = ctx;
  const clock = clockOf(h);
  return (
    <Entry ctx={ctx} id={anchor('thread', h.id)} title={names.hook.get(h.id)!} meta={[h.category?.replace(/_/g, ' ')]} level={level}>
      {clock && <Clock ctx={ctx} filled={clock.filled} size={clock.size} label={clock.label} />}
      <Field ctx={ctx} md={h.description} />
      <Facts ctx={ctx} label="Linked" items={[
        ...pick(names.npc, h.npc_ids), ...pick(names.place, h.location_ids), ...pick(names.faction, h.faction_ids), ...pick(names.module, [h.module_id]),
      ]} />
      <Field ctx={ctx} label="What the players know" md={h.player_text} />
      <Bullets ctx={ctx} label="History" items={historyLines(ctx, 'hook', h.id)} />
      <DmNotes ctx={ctx} md={h.dm_only_notes} />
    </Entry>
  );
}

export const threadsSection: BookSection = {
  key: 'threads',
  count: data => data.tables.hooks.length + data.tables.ideas.length,
  body: ctx => {
    const t = ctx.data.tables;
    return (
      <>
        {THREAD_STATES.map(([state, label]) => {
          const rows = t.hooks.filter(h => threadState(h) === state).sort(byText<Hook>(h => h.title));
          if (rows.length === 0) return null;
          return (
            <Entry key={state} ctx={ctx} id={`threads-${state}`} title={label}>
              {rows.map(h => <ThreadEntry key={h.id} ctx={ctx} hook={h} />)}
            </Entry>
          );
        })}
        {ctx.options.dmNotes && t.ideas.length > 0 && (
          <Entry ctx={ctx} id="threads-inbox" title="Inbox">
            <Bullets ctx={ctx} items={t.ideas.map(i => `${refsToNames(i.text ?? '').trim()}${i.tag ? ` (${i.tag})` : ''}`)} />
          </Entry>
        )}
      </>
    );
  },
};
