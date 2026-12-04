import { describe, it, expect } from 'vitest';
import { cleanPlan, type KnownIds } from './moduleBookPlan';

const known: KnownIds = {
  modules: new Set(['mod1', 'mod2']),
  sceneModule: new Map([['sc1', 'mod1'], ['sc2', 'mod1'], ['sc3', 'mod2']]),
  npcs: new Set(['n1']),
  places: new Set(['l1']),
  encounters: new Set(['e1']),
};

describe('cleanPlan', () => {
  it('keeps the text and the ids that exist', () => {
    const plan = cleanPlan({
      title: ' The Vault ', tagline: 'Go in.', background: 'B', overview: 'O', running: 'R', conclusion: 'C',
      hooks: [{ title: 'Will', text: 'Read it.' }, { title: 'Empty', text: '' }],
      chapters: [{ module_id: 'mod1', intro: 'I', outro: 'X', scenes: [
        { scene_id: 'sc1', lead_in: 'Down.', npc_ids: ['n1', 'ghost'], location_id: 'l1', encounter_ids: ['e1', 'e9'] },
      ] }],
    }, known);
    expect(plan.title).toBe('The Vault');
    expect(plan.hooks).toEqual([{ title: 'Will', text: 'Read it.' }]);
    expect(plan.chapters[0].scenes[0]).toEqual({ scene_id: 'sc1', lead_in: 'Down.', npc_ids: ['n1'], location_id: 'l1', encounter_ids: ['e1'] });
  });

  it('reads ids written with their kind, and drops unknown or repeated ones', () => {
    const plan = cleanPlan({ chapters: [
      { module_id: '[module:mod1]', scenes: [
        { scene_id: 'scene:sc1', npc_ids: ['npc:n1', '[npc:n1]'], location_id: 'place:l1', encounter_ids: [] },
        { scene_id: 'sc1', npc_ids: [] },
        { scene_id: 'sc3', npc_ids: [] },
      ] },
      { module_id: 'mod1', scenes: [] },
      { module_id: 'nope', scenes: [] },
    ] }, known);
    expect(plan.chapters).toHaveLength(1);
    // sc3 belongs to another module; the second sc1 is a repeat.
    expect(plan.chapters[0].scenes.map(s => s.scene_id)).toEqual(['sc1']);
    expect(plan.chapters[0].scenes[0].npc_ids).toEqual(['n1']);
    expect(plan.chapters[0].scenes[0].location_id).toBe('l1');
  });

  it('turns anything else into an empty plan', () => {
    for (const raw of [null, 'text', 42, { chapters: 'no' }]) {
      const plan = cleanPlan(raw, known);
      expect(plan.chapters).toEqual([]);
      expect(plan.title).toBe('');
    }
  });
});
