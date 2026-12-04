// Template: the campaign itself, its pitch, the story so far, the world as the
// campaign sees it, and the table's house rules.

import { View } from '@react-pdf/renderer';
import { ruleLine, rulesOf, writtenRules } from '../../houseRules';
import { dateOf, formatWorldDate, monthsOf, yearSuffix } from '../../calendar';
import { hasText } from '../markdown';
import { Bullets, Facts, Field } from '../primitives';
import type { BookSection } from './section';
import type { PdfCtx } from './shared';

const rules = (ctx: PdfCtx) => writtenRules(rulesOf(ctx.data.campaign.house_rules));

function OverviewBody({ ctx }: { ctx: PdfCtx }) {
  const { campaign: c, world, tables: t } = ctx.data;
  const today = dateOf(c.world_date);
  const active = t.player_characters.filter(p => p.is_active);
  return (
    <View>
      <Facts ctx={ctx} label="World" items={world ? [world.name, world.era ?? ''].filter(Boolean) : []} />
      <Facts ctx={ctx} label="In the world it is" items={today ? [formatWorldDate(today, monthsOf(world?.calendar_months), yearSuffix(world?.calendar))] : []} />
      <Facts ctx={ctx} label="The party" items={active.map(p => ctx.names.pc.get(p.id)!)} />
      <Facts ctx={ctx} label="Sessions played" items={[String(t.sessions.filter(s => s.status === 'done').length || '')]} />
      <Field ctx={ctx} label="The pitch" md={c.description} />
      <Field ctx={ctx} label="The story so far" md={c.plot_summary} />
      <Field ctx={ctx} label="The world" md={c.world_info} />
      <Field ctx={ctx} label="Major characters" md={c.major_characters} />
      <Bullets ctx={ctx} label="House rules" items={rules(ctx).map(r => `${r.topic}. ${ruleLine(r)}`)} />
    </View>
  );
}

export const overviewSection: BookSection = {
  key: 'overview',
  count: data => [data.campaign.description, data.campaign.plot_summary, data.campaign.world_info, data.campaign.major_characters]
    .filter(hasText).length + writtenRules(rulesOf(data.campaign.house_rules)).length,
  body: ctx => <OverviewBody ctx={ctx} />,
};
