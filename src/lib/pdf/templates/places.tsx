// Template: places, each with its map, read-aloud text and who is found there.
// Places are grouped under the place they sit within.

import type { Location } from '../../database.types';
import { economyLabel } from '../../campaignMarkdown';
import { anchor } from '../context';
import { Bullets, DmNotes, Entry, Facts, Field, Figure, ReadAloud } from '../primitives';
import { allNpcs } from './cast';
import type { BookSection } from './section';
import { byText, historyLines, pictureOf, type PdfCtx } from './shared';

export const allPlaces = (ctx: PdfCtx) => [...ctx.data.tables.locations, ...ctx.data.canon.locations];

/** One place. `brief` leaves out its history and the places within it. */
export function PlaceEntry({ ctx, place: l, brief = false, level = 2 }: { ctx: PdfCtx; place: Location; brief?: boolean; level?: 2 | 3 }) {
  const { names } = ctx;
  const canon = ctx.data.canon.locations.some(x => x.id === l.id);
  return (
    <Entry ctx={ctx} id={anchor('place', l.id)} title={names.place.get(l.id)!} level={level}
      meta={[l.location_type, l.region, l.population ? `population ${l.population}` : null, l.status,
        l.parent_id ? `within ${names.place.get(l.parent_id) ?? 'a place'}` : null, canon && !brief ? 'world canon' : null]}>
      <Figure ctx={ctx} picture={pictureOf(ctx, l.map_path)} caption={`Map of ${names.place.get(l.id)}`} maxHeight={brief ? 240 : 340} />
      <ReadAloud ctx={ctx} md={l.read_aloud} />
      <Field ctx={ctx} label="Description" md={l.description} />
      <Field ctx={ctx} label="Population" md={l.population_notes} />
      <Field ctx={ctx} label={economyLabel(l)} md={l.economy || l.economy_theme} />
      <Field ctx={ctx} label="Religion" md={l.religion} />
      <Field ctx={ctx} label="Defenses" md={l.defenses} />
      <Field ctx={ctx} label="Key locations" md={l.key_locations} />
      {!brief && <Field ctx={ctx} label="History" md={l.history} />}
      <Facts ctx={ctx} label="People here" items={allNpcs(ctx).filter(n => n.location_id === l.id).map(n => names.npc.get(n.id)!)} />
      {!brief && <Facts ctx={ctx} label="Places within" items={allPlaces(ctx).filter(c => c.parent_id === l.id).map(c => names.place.get(c.id)!)} />}
      {!brief && <Bullets ctx={ctx} label="History at the table" items={historyLines(ctx, 'location', l.id)} />}
      <DmNotes ctx={ctx} md={l.dm_notes} />
    </Entry>
  );
}

/** Places in reading order: each top-level place, then the places within it, depth first. */
export function placesInOrder(ctx: PdfCtx): Location[] {
  const all = allPlaces(ctx);
  const ids = new Set(all.map(l => l.id));
  const children = (parent: string | null) => all
    .filter(l => (parent === null ? !l.parent_id || !ids.has(l.parent_id) : l.parent_id === parent))
    .sort(byText<Location>(l => l.name));
  const out: Location[] = [];
  const seen = new Set<string>();
  const walk = (l: Location) => {
    if (seen.has(l.id)) return;
    seen.add(l.id);
    out.push(l);
    children(l.id).forEach(walk);
  };
  children(null).forEach(walk);
  // A loop of parents leaves some unvisited; add them at the end.
  all.filter(l => !seen.has(l.id)).sort(byText<Location>(l => l.name)).forEach(walk);
  return out;
}

export const placesSection: BookSection = {
  key: 'places',
  count: data => data.tables.locations.length + data.canon.locations.length,
  intro: () => 'Each place is followed by the places within it.',
  body: ctx => placesInOrder(ctx).map(l => <PlaceEntry key={l.id} ctx={ctx} place={l} />),
};
