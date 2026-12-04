// Template: the sessions in order, each with its recap, what was handed out,
// what was left open and the plan the DM prepared.

import type { Session } from '../../database.types';
import { pick } from '../../campaignMarkdown';
import { dateOf, formatSpan, monthsOf, yearSuffix } from '../../calendar';
import { formatSessionDate, planIds, STATUS_LABEL } from '../../sessionLifecycle';
import { anchor } from '../context';
import { Bullets, DmNotes, Entry, Field } from '../primitives';
import type { BookSection } from './section';
import { holdingLine, type PdfCtx } from './shared';

/** One session. */
export function SessionEntry({ ctx, session: s }: { ctx: PdfCtx; session: Session }) {
  const { names, data } = ctx;
  const start = dateOf(s.world_start);
  const months = monthsOf(data.world?.calendar_months);
  const prep = s.status !== 'done';
  return (
    <Entry ctx={ctx} id={anchor('session', s.id)} title={names.session.get(s.id)!}
      meta={[STATUS_LABEL[s.status] ?? s.status, s.session_date ? formatSessionDate(s.session_date) : null,
        start ? `in the world ${formatSpan(start, dateOf(s.world_end), months, yearSuffix(data.world?.calendar))}` : null]}>
      <Field ctx={ctx} label="Recap" md={s.summary} />
      <Field ctx={ctx} label="Player recap" md={s.player_recap} />
      <Field ctx={ctx} label="Combat" md={s.combats} />
      <Field ctx={ctx} label="Loot and rewards" md={s.loot_rewards} />
      <Bullets ctx={ctx} label="Handed out" items={data.tables.item_holdings.filter(h => h.session_id === s.id).flatMap(h => holdingLine(ctx, h, true) ?? [])} />
      <Field ctx={ctx} label="Left open" md={s.hooks_notes} />
      {(prep || ctx.options.dmNotes) && (
        <>
          <Bullets ctx={ctx} label="Agenda" items={pick(names.scene, planIds(s.plan, 'agenda'))} />
          <Bullets ctx={ctx} label="Threads to dangle" items={pick(names.hook, planIds(s.plan, 'threads'))} />
          <Bullets ctx={ctx} label="Encounters" items={pick(names.encounter, planIds(s.plan, 'encounters'))} />
          <Bullets ctx={ctx} label="Likely NPCs" items={pick(names.npc, planIds(s.plan, 'npcs'))} />
        </>
      )}
      <DmNotes ctx={ctx} label="Prep notes" md={s.prep_notes} />
      <DmNotes ctx={ctx} md={s.dm_notes} />
    </Entry>
  );
}

export const sessionsSection: BookSection = {
  key: 'sessions',
  count: data => data.tables.sessions.length,
  body: ctx => [...ctx.data.tables.sessions].sort((a, b) => a.session_number - b.session_number).map(s => <SessionEntry key={s.id} ctx={ctx} session={s} />),
};
