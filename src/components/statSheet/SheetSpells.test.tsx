import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { StatBlockBody } from '../tabs/CreatureStatblocks';
import type { MonsterStatblock } from '../../lib/database.types';
import type { Spellcasting } from '../../lib/spellcasting';

const mage = (over: Partial<Spellcasting> = {}): Spellcasting => ({
  ability: 'int', save_dc: 14, attack: 6,
  slots: [{ level: 1, max: 4, used: 1 }],
  spells: [
    { id: 'a', name: 'Fire Bolt', level: 0, uses: null, used: 0 },
    { id: 'b', name: 'Shield', level: 1, uses: null, used: 0 },
    { id: 'c', name: 'Fireball', level: 3, uses: 2, used: 0 },
    { id: 'd', name: 'Fly', level: 3, uses: 2, used: 0 },
  ],
  ...over,
});
const sheet = (over: Partial<MonsterStatblock> = {}) => ({
  id: 's1', name: 'Mage', creature_type: 'humanoid', challenge_rating: '6', armor_class: 12, hit_points: 40,
  content: 'Medium humanoid\n\n### Traits\n**Magic Resistance.** Advantage on saves against spells.\n\n### Actions\nDagger. +5 to hit, 1d4 + 2 piercing.\n\n### Reactions\nCounter. Stops a spell.',
  spellcasting: mage(), ...over,
}) as MonsterStatblock;

describe('a stat sheet as read at the table', () => {
  it('shows each kind of ability under its own heading, names set apart', () => {
    render(<StatBlockBody m={sheet()} />);
    const traits = screen.getByRole('region', { name: 'Traits' });
    expect(within(traits).getByText('Magic Resistance.').className).toBe('sb-entry-name');
    expect(within(screen.getByRole('region', { name: 'Actions' })).getByText('Dagger.')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Reactions' })).getByText('Counter.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Bonus actions' })).toBeNull();
    expect(screen.getByText('Medium humanoid')).toBeTruthy();
  });

  it('sets the spells out by cantrips, slots and uses', () => {
    render(<StatBlockBody m={sheet()} />);
    const spells = screen.getByRole('region', { name: 'Spells & cantrips' });
    expect(within(spells).getByText('Fire Bolt')).toBeTruthy();
    expect(within(spells).getByText('2/day each')).toBeTruthy();
    expect(within(spells).getByRole('group', { name: '1st-level slots: 1 of 4 used' })).toBeTruthy();
    // Without a way to save, the boxes only show (the spell attack is still a die to roll).
    expect(within(spells).queryAllByRole('button', { name: /, use \d/ })).toHaveLength(0);
    expect(within(spells).getByRole('button', { name: /\+6 to hit/ })).toBeTruthy();
  });

  it('ticks uses and slots off, and a long rest brings them back', () => {
    const onSpellcasting = vi.fn();
    render(<StatBlockBody m={sheet()} onSpellcasting={onSpellcasting} />);
    fireEvent.click(screen.getByRole('button', { name: 'Fireball, use 2' }));
    expect(onSpellcasting.mock.calls[0][0].spells.find((s: { id: string }) => s.id === 'c').used).toBe(2);
    fireEvent.click(screen.getByRole('button', { name: '1st-level slots, use 1' }));
    expect(onSpellcasting.mock.calls[1][0].slots[0].used).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '↺ Long rest' }));
    const rested = onSpellcasting.mock.calls[2][0] as Spellcasting;
    expect(rested.slots[0].used).toBe(0);
  });

  it('keeps a box the same, ticked or not, so ticking never shifts the row', () => {
    render(<StatBlockBody m={sheet()} onSpellcasting={vi.fn()} />);
    const spent = screen.getByRole('button', { name: '1st-level slots, use 1' });
    const fresh = screen.getByRole('button', { name: '1st-level slots, use 2' });
    expect(spent.className).toContain('on');
    expect(fresh.className).not.toContain('on');
    // The tick is in both; only the spent box shows it.
    expect([spent.textContent, fresh.textContent]).toEqual(['✓', '✓']);
  });

  it('keeps each spell’s comma with its name, so a line never starts with one', () => {
    const { container } = render(<StatBlockBody m={sheet({ spellcasting: mage({ spells: [
      { id: 'a', name: 'Greater Invisibility', level: 1, uses: null, used: 0 },
      { id: 'b', name: 'Ice Storm', level: 1, uses: null, used: 0 },
    ] }) })} />);
    expect(Array.from(container.querySelectorAll('.sb-spell-item')).map(e => e.textContent)).toEqual(['Greater Invisibility,', 'Ice Storm']);
  });

  it('opens what an SRD spell does, and leaves names the SRD hasn’t as text', async () => {
    render(<StatBlockBody m={sheet({ spellcasting: mage({ spells: [...mage().spells, { id: 'e', name: 'Hex Bolt', level: 1, uses: null, used: 0 }] }) })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fireball' }));
    const card = screen.getByRole('article', { name: 'Fireball' });
    expect(within(card).getByText('3rd-level evocation · SRD 5.1')).toBeTruthy();
    expect(within(card).getByText('150 feet')).toBeTruthy();
    expect(within(card).getByText('At higher levels.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Hex Bolt' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close Fireball' }));
    expect(screen.queryByRole('article', { name: 'Fireball' })).toBeNull();
  });

  it('reads an opened spell as the sheet casts it: its DC, to-hit, modifier and level', async () => {
    render(<StatBlockBody m={sheet({ int: 17, content: `${sheet().content}\n\nThe mage is a 9th-level spellcaster.` })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fireball' }));
    const card = screen.getByRole('article', { name: 'Fireball' });
    // A save spell: its DC, and no to-hit.
    expect(card.querySelector('.srd-caster')!.textContent).toBe('As Mage casts it · spell save DC 14');
    expect(within(card).getByText('DC 14').className).toBe('srd-tailor');
    expect(within(card).getByRole('button', { name: '8d6' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Fire Bolt' }));
    const bolt = screen.getByRole('article', { name: 'Fire Bolt' });
    expect(bolt.querySelector('.srd-caster')!.textContent).toBe('As Mage casts it · +6 to hit · 9th-level spellcaster');
    expect(within(bolt).getByRole('button', { name: '+6 to hit' })).toBeTruthy();
    expect(within(bolt).getByText(/its 9th level:/)).toBeTruthy();
    // The 5th-level step in the text, and again as what it does at the mage's 9th level.
    expect(within(bolt).getAllByRole('button', { name: '2d10' })).toHaveLength(2);
    // A spell with nothing of the caster's in it has no line.
    fireEvent.click(screen.getByRole('button', { name: 'Fly' }));
    expect(screen.getByRole('article', { name: 'Fly' }).querySelector('.srd-caster')).toBeNull();
  });

  it('reads spells from the SRD the sheet was copied from', async () => {
    render(<StatBlockBody m={sheet({ tags: 'SRD 5.2.1' })} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Fly' }));
    expect(within(screen.getByRole('article', { name: 'Fly' })).getByText(/SRD 5\.2\.1/)).toBeTruthy();
  });

  it('offers a long rest only once something is spent', () => {
    render(<StatBlockBody m={sheet({ spellcasting: mage({ slots: [{ level: 1, max: 2, used: 0 }] }) })} onSpellcasting={vi.fn()} />);
    expect(screen.queryByRole('button', { name: '↺ Long rest' })).toBeNull();
  });
});
