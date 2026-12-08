import { describe, it, expect } from 'vitest';
import { entryOf, headingOf, parseSections, sectionEntries, serializeSections, emptySections } from './statSections';

describe('stat sheet sections', () => {
  it('knows a heading however it is written', () => {
    expect(headingOf('### Actions')).toBe('actions');
    expect(headingOf('Actions')).toBe('actions');
    expect(headingOf('**Bonus Actions:**')).toBe('bonus');
    expect(headingOf('## LEGENDARY ACTIONS')).toBe('legendary');
    expect(headingOf('Special Traits')).toBe('traits');
    expect(headingOf('Actions speak louder than words.')).toBeNull();
    expect(headingOf('Multiattack. Two attacks.')).toBeNull();
  });

  it('reads an SRD copy: bare headings, the type line before them', () => {
    const s = parseSections('Small humanoid (goblinoid), neutral evil\n\nTraits\nNimble Escape. Disengage or Hide.\n\nActions\nScimitar. +4 to hit.\nShortbow. +4 to hit.');
    expect(s.overview).toBe('Small humanoid (goblinoid), neutral evil');
    expect(s.traits).toBe('Nimble Escape. Disengage or Hide.');
    expect(s.actions).toBe('Scimitar. +4 to hit.\nShortbow. +4 to hit.');
    expect(s.bonus).toBe('');
  });

  it('keeps text with no headings as the overview', () => {
    const s = parseSections('Multiattack. Two claws.\nClaw. +5 to hit.');
    expect(s.overview).toBe('Multiattack. Two claws.\nClaw. +5 to hit.');
    expect(s.actions).toBe('');
  });

  it('writes sections under headings, leaving out empty ones, and reads them back', () => {
    const s = { ...emptySections(), overview: 'Medium fiend', traits: 'Magic Resistance. Advantage.', reactions: 'Parry. +2 AC.' };
    const text = serializeSections(s);
    expect(text).toBe('Medium fiend\n\n### Traits\nMagic Resistance. Advantage.\n\n### Reactions\nParry. +2 AC.');
    expect(parseSections(text)).toEqual(s);
    expect(serializeSections(emptySections())).toBe('');
  });

  it('joins a section that appears twice', () => {
    expect(parseSections('### Actions\nBite. +3.\n### Actions\nClaw. +3.').actions).toBe('Bite. +3.\nClaw. +3.');
  });
});

describe('stat sheet entries', () => {
  it('sets the name of an entry apart', () => {
    expect(entryOf('Multiattack. The ogre makes two attacks.')).toEqual({ name: 'Multiattack', text: 'The ogre makes two attacks.' });
    expect(entryOf('Legendary Resistance (3/Day). If it fails a save, it succeeds.')).toEqual({ name: 'Legendary Resistance (3/Day)', text: 'If it fails a save, it succeeds.' });
    expect(entryOf('**Brave.** Advantage on saves.')).toEqual({ name: 'Brave', text: 'Advantage on saves.' });
    expect(entryOf('***Parry.*** +2 AC.')).toEqual({ name: 'Parry', text: '+2 AC.' });
    expect(entryOf('**Longsword**. +6 to hit.')).toEqual({ name: 'Longsword', text: '+6 to hit.' });
  });

  it('leaves sentences and list items without a name', () => {
    expect(entryOf('The dragon can take 3 legendary actions, choosing from the options below. Only one at a time.').name).toBeNull();
    expect(entryOf('Only one legendary action can be used at a time.').name).toBeNull();
    expect(entryOf('- 1st level (4 slots): shield')).toEqual({ name: null, text: '1st level (4 slots): shield', item: true });
  });

  it('splits a section into entries, skipping blank lines', () => {
    expect(sectionEntries('Bite. +3.\n\nClaw. +3.').map(e => e.name)).toEqual(['Bite', 'Claw']);
  });
});
