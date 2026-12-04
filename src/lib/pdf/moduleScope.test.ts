import { describe, it, expect } from 'vitest';
import { sampleCampaign } from '../../test/sampleCampaign';
import { EMPTY_PLAN, MAX_DIGEST_CHARS } from '../moduleBookPlan';
import { appendixOf, buildDigest, knownIds, mentions, moduleScope } from './moduleScope';

describe('moduleScope', () => {
  it('holds the chosen modules with their parts and scenes in order, and their open threads', () => {
    const scope = moduleScope(sampleCampaign(), ['mod1']);
    expect(scope.modules.map(m => m.id)).toEqual(['mod1']);
    expect(scope.parts.get('mod1')!.map(p => p.id)).toEqual(['sub1', 'sub2']);
    expect(scope.scenes.get('sub1')!.map(s => s.id)).toEqual(['sc1', 'sc2']);
    expect(scope.threads.map(h => h.id)).toEqual(['h1']);
  });

  it('is empty for modules that aren’t there', () => {
    expect(moduleScope(sampleCampaign(), ['nope']).modules).toEqual([]);
  });
});

describe('mentions', () => {
  it('finds new and old style mentions by kind', () => {
    const m = mentions(['Ask @[Sable](npc:n1) at [[location:00000000-0000-0000-0000-000000000001:the inn]].', '[[creature:00000000-0000-0000-0000-000000000002]]']);
    expect([...m.get('npc')!]).toEqual(['n1']);
    expect([...m.get('location')!]).toEqual(['00000000-0000-0000-0000-000000000001']);
    expect([...m.get('statblock')!]).toEqual(['00000000-0000-0000-0000-000000000002']);
  });
});

describe('appendixOf', () => {
  it('gathers who and what the chapters use, from mentions and links even without a plan', () => {
    const data = sampleCampaign();
    const a = appendixOf(data, moduleScope(data, ['mod1']), EMPTY_PLAN);
    expect(a.npcs).toEqual(['n1']); // mentioned in a scene's DM notes
    expect(a.encounters).toEqual(['e1']); // linked to a part
    // the encounter's swarm, and the stat sheet of the NPC who appears
    expect(a.statblocks.sort()).toEqual(['m1', 'm2']);
  });

  it('adds what the plan puts in scenes', () => {
    const data = sampleCampaign();
    const scope = moduleScope(data, ['mod1']);
    const a = appendixOf(data, scope, { ...EMPTY_PLAN, chapters: [{ module_id: 'mod1', intro: '', outro: '', scenes: [
      { scene_id: 'sc2', lead_in: '', npc_ids: ['n2'], location_id: 'l3', encounter_ids: [] },
    ] }] });
    expect(a.npcs).toEqual(['n2', 'n1']);
    expect(a.places).toEqual(['l3']);
  });
});

describe('buildDigest', () => {
  it('gives the assistant every module, scene, NPC and place with its id, and mentions with theirs', () => {
    const data = sampleCampaign();
    const scope = moduleScope(data, ['mod1']);
    const d = buildDigest(data, scope);
    expect(d).toContain('[module:mod1] 1 · Into the Thorne Vault');
    expect(d).toContain('[scene:sc3] The Guardian Wakes');
    expect(d).toContain('[npc:n2] Old Merrit');
    expect(d).toContain('[place:l3] The Thorne Vault');
    expect(d).toContain('[encounter:e1] Rat Tide');
    expect(d).toContain('Sable Thorne [npc:n1]');
    expect(d).toContain('[thread:h1] The baron’s will');
    const known = knownIds(data, scope);
    expect(known.sceneModule.get('sc3')).toBe('mod1');
  });

  it('shortens a long campaign to fit', () => {
    const data = sampleCampaign();
    data.tables.npcs = Array.from({ length: 900 }, (_, i) => ({ ...data.tables.npcs[0], id: `n${i}`, description: 'x'.repeat(400), hooks_motivations: 'y'.repeat(400) }));
    const d = buildDigest(data, moduleScope(data, ['mod1']));
    expect(d.length).toBeLessThanOrEqual(MAX_DIGEST_CHARS);
    expect(d).toContain('[scene:sc1]');
  });
});
