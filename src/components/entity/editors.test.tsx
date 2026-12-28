import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { Faction, Location, LoreEntry, MonsterStatblock, NPC, PlayerCharacter } from '../../lib/database.types';
import { PlayerSharesContext, type PlayerSharesValue } from '../../context/playerShares';

const h = vi.hoisted(() => ({ confirm: vi.fn() }));
vi.mock('../../context/ConfirmContext', () => ({ useConfirm: () => h.confirm }));
vi.mock('../ui/SlashField', () => ({
  SlashField: ({ value, onChange, readOnly, placeholder }: { value: string; onChange: (v: string) => void; readOnly?: boolean; placeholder?: string }) => (
    <textarea aria-label="rich text" value={value ?? ''} readOnly={readOnly} placeholder={placeholder} onChange={e => onChange(e.target.value)} />
  ),
}));
vi.mock('../session/SessionHistory', () => ({ SessionHistory: () => <div>Session history list</div> }));
vi.mock('../session/SessionUpdateBand', () => ({ SessionUpdateBand: () => null }));

import { NPCEditor } from './NPCEditor';
import { FactionEditor } from './FactionEditor';
import { LocationEditor } from './LocationEditor';
import { PCEditor } from './PCEditor';
import { StatSheetEditor } from './StatSheetEditor';
import { LoreEditor } from './LoreEditor';

const npc = (over: Partial<NPC> = {}) => ({
  id: 'n1', name: 'Brenna', role: 'Harbormaster', affiliation: null, status: 'active', disposition: null, description: 'Tall.',
  hooks_motivations: null, dm_notes: null, location: null, location_id: null, first_session: null, met_by_pcs: false, faction_ids: [], statblock_id: null,
  world_id: 'w1', ...over,
}) as NPC;
const faction = (over: Partial<Faction> = {}) => ({ id: 'f1', name: 'The Grey Hand', faction_type: 'criminal', overview: null, key_figures: null, key_figure_ids: [], agenda: null, dm_notes: null, ...over }) as Faction;
const pc = (over: Partial<PlayerCharacter> = {}) => ({
  id: 'p1', character_name: 'Kael', player_name: 'Sam', race: null, class: null, background: null, story_hooks: null,
  key_npcs: null, key_npc_ids: [], dm_notes: null, is_active: true, faction_ids: [], statblock_id: null, level: 5, max_hp: null, armor_class: null, ...over,
}) as PlayerCharacter;
const place = (id: string, parent_id: string | null = null) => ({ id, name: id, parent_id, region: null, location_type: 'town', population: null, status: null, description: null, history: null, dm_notes: null }) as Location;

const openTab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

beforeEach(() => { h.confirm.mockReset().mockResolvedValue(true); });

describe('NPCEditor', () => {
  it('keeps empty optional sections in an Add row until asked for', () => {
    render(<NPCEditor npc={npc()} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.queryByText('DM notes')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ DM notes' }));
    expect(screen.getByText('DM notes')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ DM notes' })).toBeNull();
  });

  it('shows sections that have something in them', () => {
    render(<NPCEditor npc={npc({ hooks_motivations: 'Wants the letter back.' })} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getByText('Hooks & motivations')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '+ Hooks & motivations' })).toBeNull();
  });

  it('leaves campaign-only parts out of the world', () => {
    render(<NPCEditor npc={npc()} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getByText('NPC · in canon')).toBeTruthy();
    expect(screen.queryByText('Session history list')).toBeNull();
    expect(screen.queryByLabelText('First session #')).toBeNull();
    // Whether the party has met them, and how they feel, is each campaign's own.
    expect(screen.queryByText('Met by PCs')).toBeNull();
    expect(screen.queryByLabelText('Toward the party')).toBeNull();
  });

  it('makes an SRD creature the NPC’s own stat sheet', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const copySrd = vi.fn().mockResolvedValue('sb-new');
    const sheets = [{ id: 'sb-old', name: 'Thug' }, { id: 'sb-new', name: 'Brenna' }];
    render(<NPCEditor npc={npc({ statblock_id: 'sb-old' })} scope="campaign" factions={[]} locations={[]} statblocks={sheets} save={save} remove={vi.fn()}
      sheetImport={{ statblockById: () => undefined, saveStatblock: vi.fn(), copySrd }} />);
    openTab('Stat sheet');
    fireEvent.click(screen.getByRole('button', { name: 'From the SRD…' }));
    fireEvent.change(await screen.findByLabelText('Search creatures'), { target: { value: 'bandit captain' } });
    expect(await screen.findByText(/Copies Bandit Captain in as Brenna’s stat sheet, in place of Thug/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Use for this NPC' }));
    await waitFor(() => expect(copySrd).toHaveBeenCalledWith(expect.objectContaining({ name: 'Bandit Captain' }), expect.any(String), 'Brenna'));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ statblock_id: 'sb-new' })), { timeout: 2000 });
  });

  it('offers no SRD sheet where there’s no way to save one', () => {
    render(<NPCEditor npc={npc({ statblock_id: 'sb-old' })} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    openTab('Stat sheet');
    expect(screen.queryByRole('button', { name: 'From the SRD…' })).toBeNull();
  });

  it('gives personality, ideals, flaws and roleplay notes a tab each, and saves all of them', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<NPCEditor npc={npc()} scope="world" factions={[]} locations={[]} statblocks={[]} save={save} remove={vi.fn()} />);
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Overview', 'Personality', 'Ideals', 'Flaws', 'Roleplay notes', 'Stat sheet']);
    for (const name of ['Personality', 'Ideals', 'Flaws', 'Roleplay notes']) {
      openTab(name);
      const box = screen.getByLabelText('rich text') as HTMLTextAreaElement;
      expect(box.value).toBe('');
      fireEvent.change(box, { target: { value: `Her ${name}` } });
    }
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      personality: 'Her Personality', ideals: 'Her Ideals', flaws: 'Her Flaws', roleplay_notes: 'Her Roleplay notes', description: 'Tall.',
    })), { timeout: 2000 });
  });

  it('moves between tabs with the arrow keys and marks the ones with something in them', () => {
    render(<NPCEditor npc={npc({ ideals: 'Order.' })} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    const marked = screen.getAllByRole('tab').filter(t => t.querySelector('.ent-tab-dot')).map(t => t.textContent);
    expect(marked).toEqual(['Ideals']);
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowLeft' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Stat sheet');
    expect(document.activeElement?.textContent).toBe('Stat sheet');
    fireEvent.keyDown(screen.getByRole('tablist'), { key: 'Home' });
    expect(screen.getByRole('tab', { selected: true }).textContent).toBe('Overview');
  });

  it('keeps the tabs open to read, but not to write, when canon is locked', () => {
    render(<NPCEditor npc={npc({ flaws: 'Greedy.' })} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()}
      canon={{ origin: 'imported', onOpenInCanon: vi.fn(), onPublish: vi.fn(), onDetach: vi.fn() }} />);
    openTab('Flaws');
    const box = screen.getByLabelText('rich text') as HTMLTextAreaElement;
    expect(box.value).toBe('Greedy.');
    expect(box.readOnly).toBe(true);
  });

  it('shows the linked stat sheet in its tab', () => {
    const sheet = { id: 'sb1', name: 'Thug', armor_class: 11, hit_points: 32, content: '### Actions\n**Mace.** +4 to hit.' } as MonsterStatblock;
    render(<NPCEditor npc={npc({ statblock_id: 'sb1' })} scope="campaign" factions={[]} locations={[]} statblocks={[{ id: 'sb1', name: 'Thug' }]} save={vi.fn()} remove={vi.fn()}
      sheetImport={{ statblockById: id => (id === 'sb1' ? sheet : undefined), saveStatblock: vi.fn() }} />);
    expect(screen.queryByText('32')).toBeNull();
    openTab('Stat sheet');
    expect(screen.getByText('32')).toBeTruthy();
    expect(screen.getByText(/Mace/)).toBeTruthy();
  });

  it('says which campaigns use a canon NPC', () => {
    const onOpenCampaign = vi.fn();
    render(<NPCEditor npc={npc()} scope="world" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()}
      usedIn={[{ id: 'c1', name: 'Test' }]} onOpenCampaign={onOpenCampaign} />);
    fireEvent.click(screen.getByRole('button', { name: 'Test' }));
    expect(onOpenCampaign).toHaveBeenCalledWith('c1');
  });

  it('saves what was typed', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<NPCEditor npc={npc()} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={save} remove={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Role'), { target: { value: 'Smuggler' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Brenna', role: 'Smuggler' })), { timeout: 2000 });
  });

  it('leaves whether they’ve met and how they feel open when canon is locked: those are this table’s', () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<NPCEditor npc={npc({ met_by_pcs: false })} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={save} remove={vi.fn()}
      canon={{ origin: 'imported', onOpenInCanon: vi.fn(), onPublish: vi.fn(), onDetach: vi.fn() }} />);
    expect((screen.getByLabelText('Name') as HTMLInputElement).closest('fieldset')!.disabled).toBe(true);
    const toward = screen.getByLabelText('Toward the party') as HTMLInputElement;
    expect(toward.closest('fieldset')).toBeNull();
    expect(screen.getByRole('button', { name: 'No' }).closest('fieldset')).toBeNull();
  });

  it('warns that deleting a canon NPC removes it everywhere', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    render(<NPCEditor npc={npc()} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={remove}
      canon={{ origin: 'imported', onOpenInCanon: vi.fn(), onPublish: vi.fn(), onDetach: vi.fn() }} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByText('Delete NPC'));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('n1'));
    expect(h.confirm.mock.calls[0][0].message).toMatch(/every campaign/);
  });

  it('links the place the NPC is found, and keeps the old text beside it until cleared', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const onOpenLocation = vi.fn();
    render(<NPCEditor npc={npc({ location: 'Down at the docks', location_id: 'l1' })} scope="campaign" factions={[]} statblocks={[]}
      locations={[{ id: 'l1', name: 'Saltmarsh Docks', region: null }]} onOpenLocation={onOpenLocation} save={save} remove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saltmarsh Docks' }));
    expect(onOpenLocation).toHaveBeenCalledWith('l1');
    expect(screen.getByText('“Down at the docks”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('“Down at the docks”')).toBeNull();
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ location: null, location_id: 'l1' })), { timeout: 2000 });
  });

  it('unlinks a place', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<NPCEditor npc={npc({ location_id: 'l1' })} scope="campaign" factions={[]} statblocks={[]}
      locations={[{ id: 'l1', name: 'Saltmarsh Docks', region: null }]} save={save} remove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unlink Saltmarsh Docks' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ location_id: null })), { timeout: 2000 });
  });

  it('shows the affiliation it was typed with beside its factions', () => {
    render(<NPCEditor npc={npc({ affiliation: 'Runs with the Hand' })} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getByText('“Runs with the Hand”')).toBeTruthy();
  });
});

describe('FactionEditor', () => {
  it('lists the NPCs who belong to it, each opening that NPC', () => {
    const onOpenNPC = vi.fn();
    render(<FactionEditor faction={faction()} scope="world" save={vi.fn()} remove={vi.fn()} onOpenNPC={onOpenNPC}
      npcs={[{ id: 'n1', name: 'Sable Thorne', faction_ids: ['f1'] }, { id: 'n2', name: 'Brenna', faction_ids: [] }]} />);
    expect(screen.queryByText('Brenna')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Sable Thorne/ }));
    expect(onOpenNPC).toHaveBeenCalledWith('n1');
  });

  it('links its key figures, and adds one from the NPCs', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<FactionEditor faction={faction({ key_figure_ids: ['n1'] })} scope="world" save={save} remove={vi.fn()}
      npcs={[{ id: 'n1', name: 'Sable Thorne', role: null, faction_ids: [] }, { id: 'n2', name: 'Brenna', role: 'Harbormaster', faction_ids: [] }]} />);
    expect(screen.getByText('Sable Thorne')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Add a key figure' }));
    fireEvent.click(screen.getByRole('button', { name: /Brenna/ }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ key_figure_ids: ['n1', 'n2'] })), { timeout: 2000 });
  });
});

describe('PCEditor', () => {
  const npcs = [{ id: 'n1', name: 'Sable Thorne', role: 'Fence' }];

  it('links key NPCs, each opening that NPC, and names one since deleted', () => {
    const onOpenNPC = vi.fn();
    render(<PCEditor pc={pc({ key_npc_ids: ['n1', 'gone'] })} factions={[]} npcs={npcs} statblocks={[]} save={vi.fn()} remove={vi.fn()} onOpenNPC={onOpenNPC} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sable Thorne' }));
    expect(onOpenNPC).toHaveBeenCalledWith('n1');
    expect(screen.getByText('A deleted entry')).toBeTruthy();
  });

  it('keeps the key NPCs it was typed with beside the links, and saves an unlink', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<PCEditor pc={pc({ key_npcs: 'Sable, an old friend', key_npc_ids: ['n1'] })} factions={[]} npcs={npcs} statblocks={[]} save={save} remove={vi.fn()} />);
    expect(screen.getByText('“Sable, an old friend”')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Unlink Sable Thorne' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ key_npc_ids: [], key_npcs: 'Sable, an old friend' })), { timeout: 2000 });
  });

  it('edits level, HP and AC', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<PCEditor pc={pc()} factions={[]} npcs={[]} statblocks={[]} save={save} remove={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: '6' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ level: 6 })), { timeout: 2000 });
  });
});

describe('LocationEditor', () => {
  it('won’t put a place inside itself or anything within it', () => {
    const all = [place('Coast'), place('Port', 'Coast'), place('Docks', 'Port'), place('Inland')];
    render(<LocationEditor location={all[1]} scope="world" allLocations={all} npcs={[]} save={vi.fn()} remove={vi.fn()} />);
    const options = [...(screen.getByLabelText('Within') as HTMLSelectElement).options].map(o => o.textContent);
    expect(options).toEqual(['— Top level —', 'Coast', 'Inland']);
  });

  it('lists the NPCs found here and in the places inside it, and opens them', () => {
    const all = [place('Coast'), place('Port', 'Coast'), place('Docks', 'Port'), place('Inland')];
    const npcs = [
      npc({ id: 'a', name: 'Abel', role: null, location_id: 'Docks', status: 'deceased' }),
      npc({ id: 'b', name: 'Brenna', location_id: 'Port' }),
      npc({ id: 'c', name: 'Corin', location_id: 'Coast' }),
      npc({ id: 'd', name: 'Dara' }),
    ];
    const onOpenNPC = vi.fn();
    render(<LocationEditor location={all[1]} scope="world" allLocations={all} npcs={npcs} onOpenNPC={onOpenNPC} save={vi.fn()} remove={vi.fn()} />);
    openTab('NPCs');
    expect([...document.querySelectorAll('.lk-chip')].map(c => c.textContent)).toEqual(['❦BrennaHarbormaster']);
    expect([...document.querySelectorAll('.cm-chip')].map(c => c.textContent)).toEqual(['❦Abel at Docks · deceased']);
    fireEvent.click(screen.getByRole('button', { name: /Brenna/ }));
    expect(onOpenNPC).toHaveBeenCalledWith('b');
  });

  it('adds an NPC to the place, saying where they are now, and takes one off', async () => {
    const all = [place('Port'), place('Inland')];
    const npcs = [npc({ id: 'b', name: 'Brenna', location_id: 'Port' }), npc({ id: 'c', name: 'Corin', role: null, location_id: 'Inland' })];
    const onPlaceNPC = vi.fn().mockResolvedValue(undefined);
    const save = vi.fn();
    render(<LocationEditor location={all[0]} scope="campaign" allLocations={all} npcs={npcs} onPlaceNPC={onPlaceNPC} save={save} remove={vi.fn()}
      canon={{ origin: 'imported', onOpenInCanon: vi.fn(), onPublish: vi.fn(), onDetach: vi.fn() }} />);
    openTab('NPCs');
    // A locked canon place can still gain people: the link is theirs.
    fireEvent.click(screen.getByRole('button', { name: '+ Add an NPC' }));
    fireEvent.click(screen.getByRole('button', { name: /Corin.*now at Inland/ }));
    expect(onPlaceNPC).toHaveBeenCalledWith('c', 'Port');
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink Brenna' }));
    expect(onPlaceNPC).toHaveBeenLastCalledWith('b', null);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unlink Brenna' })).toBeTruthy());
    expect(save).not.toHaveBeenCalled();
  });

  it('says so when no one is found here', () => {
    render(<LocationEditor location={place('Port')} scope="world" allLocations={[]} npcs={[npc()]} save={vi.fn()} remove={vi.fn()} />);
    openTab('NPCs');
    expect(screen.getByText('No one is found here yet.')).toBeTruthy();
  });
});

describe('LocationEditor tabs', () => {
  it('saves each tab’s writing in its own field', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<LocationEditor location={place('Port')} scope="world" allLocations={[]} npcs={[]} save={save} remove={vi.fn()} />);
    expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Overview', 'Population', 'Economics', 'Religion', 'Defenses', 'Key locations', 'NPCs']);
    for (const name of ['Population', 'Economics', 'Religion', 'Defenses', 'Key locations']) {
      openTab(name);
      fireEvent.change(screen.getByLabelText('rich text'), { target: { value: `Its ${name}` } });
    }
    openTab('Population');
    fireEvent.change(screen.getByLabelText('Population', { selector: 'input' }), { target: { value: '900' } });
    openTab('Economics');
    fireEvent.change(screen.getByLabelText('Theme'), { target: { value: 'Free port' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      population: '900', population_notes: 'Its Population', economy_theme: 'Free port', economy: 'Its Economics',
      religion: 'Its Religion', defenses: 'Its Defenses', key_locations: 'Its Key locations',
    })), { timeout: 2000 });
  });

  it('lists the places directly inside it under Key locations, and opens them', () => {
    const all = [place('Coast'), place('Port', 'Coast'), place('Docks', 'Port')];
    const onOpenLocation = vi.fn();
    render(<LocationEditor location={all[0]} scope="world" allLocations={all} npcs={[]} onOpenLocation={onOpenLocation} save={vi.fn()} remove={vi.fn()} />);
    openTab('Key locations');
    expect([...document.querySelectorAll('.cm-chip')].map(c => c.textContent)).toEqual(['✦Port Town']);
    fireEvent.click(screen.getByRole('button', { name: /Port/ }));
    expect(onOpenLocation).toHaveBeenCalledWith('Port');
  });
});

describe('StatSheetEditor', () => {
  const sheet = (over: Partial<MonsterStatblock> = {}) => ({
    id: 's1', name: 'Ghoul', creature_type: 'undead', challenge_rating: '1', armor_class: 12, ac_descriptor: null, hit_points: 22, hit_dice: null,
    speed: '30 ft.', str: 13, dex: 15, con: 10, int: 7, wis: 10, cha: 6, saving_throws: null, skills: null, damage_immunities: 'poison',
    damage_resistances: null, condition_immunities: null, senses: null, languages: null, content: null, spellcasting: null, dm_notes: null, tags: null, sort_order: 0,
    ...over,
  }) as MonsterStatblock;
  const lastSaved = (save: ReturnType<typeof vi.fn>) => save.mock.calls.at(-1)![0] as MonsterStatblock;

  it('writes each kind of ability in its own section, and saves them under their headings', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<StatSheetEditor statblock={sheet({ content: 'Medium undead\n\nTraits\nStench. Smells.\n\nActions\nClaws. +4 to hit.' })} scope="campaign" save={save} remove={vi.fn()} />);
    expect((screen.getByPlaceholderText(/^Always-on abilities/) as HTMLTextAreaElement).value).toBe('Stench. Smells.');
    expect((screen.getByPlaceholderText(/^One per line: Multiattack/) as HTMLTextAreaElement).value).toBe('Claws. +4 to hit.');
    expect((screen.getByPlaceholderText(/^Size, type and alignment/) as HTMLTextAreaElement).value).toBe('Medium undead');
    // The rarer sections wait in the Add row.
    expect(screen.queryByPlaceholderText(/^Nimble Escape/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '+ Bonus actions' }));
    fireEvent.change(screen.getByPlaceholderText(/^Nimble Escape/), { target: { value: 'Leap. Jumps 20 ft.' } });
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
    expect(lastSaved(save).content).toBe('Medium undead\n\n### Traits\nStench. Smells.\n\n### Actions\nClaws. +4 to hit.\n\n### Bonus Actions\nLeap. Jumps 20 ft.');
  });

  it('asks a sheet written before sections to be sorted into them', () => {
    render(<StatSheetEditor statblock={sheet({ content: 'Claws. +4 to hit.' })} scope="campaign" save={vi.fn()} remove={vi.fn()} />);
    expect(screen.getByText(/Written before stat sheets had sections/)).toBeTruthy();
  });

  it('adds spells with how many times each can be cast', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<StatSheetEditor statblock={sheet()} scope="campaign" save={save} remove={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '+ Spells & cantrips' }));
    fireEvent.change(screen.getByLabelText('Spell save DC'), { target: { value: '13' } });
    fireEvent.change(screen.getByLabelText('1st-level slots'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: '+ Add spell' }));
    fireEvent.change(screen.getByLabelText('Spell 1 name'), { target: { value: 'Bless' } });
    fireEvent.change(screen.getByLabelText('Bless level'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Bless: times it can be cast'), { target: { value: '2' } });
    await waitFor(() => expect(lastSaved(save)?.spellcasting?.spells[0]).toMatchObject({ name: 'Bless', level: 1, uses: 2 }), { timeout: 2000 });
    expect(lastSaved(save).spellcasting).toMatchObject({ save_dc: 13, slots: [{ level: 1, max: 3, used: 0 }] });
  });

  it('keeps uses ticked off in the rail when it saves', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const spells = (used: number) => ({ ability: null, save_dc: null, attack: null, slots: [], spells: [{ id: 'f', name: 'Fireball', level: 3, uses: 2, used }] });
    const { rerender } = render(<StatSheetEditor statblock={sheet({ spellcasting: spells(0) })} scope="campaign" save={save} remove={vi.fn()} />);
    // Ticked off at the table while the editor is open…
    rerender(<StatSheetEditor statblock={sheet({ spellcasting: spells(2) })} scope="campaign" save={save} remove={vi.fn()} />);
    // …then an edit here doesn't bring the uses back.
    fireEvent.change(screen.getByLabelText('Hit points'), { target: { value: '30' } });
    await waitFor(() => expect(save).toHaveBeenCalled(), { timeout: 2000 });
    expect(lastSaved(save).spellcasting?.spells[0].used).toBe(2);
  });

  it('saves as you type, numbers as numbers', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<StatSheetEditor statblock={sheet()} scope="campaign" save={save} remove={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Hit points'), { target: { value: '30' } });
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ name: 'Ghoul', hit_points: 30, armor_class: 12, damage_immunities: 'poison' })), { timeout: 2000 });
  });

  it('opens the sheet in the rail once the last edit is saved', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const onView = vi.fn();
    render(<StatSheetEditor statblock={sheet()} scope="world" save={save} remove={vi.fn()} onView={onView} />);
    expect(screen.getByText('Stat sheet · in canon')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View sheet' }));
    await waitFor(() => expect(onView).toHaveBeenCalled());
    expect(save).toHaveBeenCalled();
  });

  it('deletes after the DM confirms', async () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const onDeleted = vi.fn();
    render(<StatSheetEditor statblock={sheet()} scope="campaign" save={vi.fn()} remove={remove} onDeleted={onDeleted} />);
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(screen.getByText('Delete stat sheet'));
    await waitFor(() => expect(remove).toHaveBeenCalledWith('s1'));
    expect(onDeleted).toHaveBeenCalled();
  });
});

describe('the player page switch', () => {
  const shares = (): PlayerSharesValue => ({
    campaignId: 'c1', page: null, loaded: true, isShared: () => false, setShared: vi.fn().mockResolvedValue(undefined),
    sharedIds: () => [], issueLink: vi.fn(), setEnabled: vi.fn(),
  });
  const lore = (over: Partial<LoreEntry> = {}) => ({ id: 'e1', title: 'The Drowned King', category: 'history', content: null, dm_only: false, ...over }) as LoreEntry;

  it('shows in a campaign, and shares the record', () => {
    const value = shares();
    render(
      <PlayerSharesContext.Provider value={value}>
        <NPCEditor npc={npc()} scope="campaign" factions={[]} locations={[]} statblocks={[]} save={vi.fn()} remove={vi.fn()} />
      </PlayerSharesContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Hidden from players' }));
    expect(value.setShared).toHaveBeenCalledWith('npc', 'n1', true);
  });

  it('stays out of world canon', () => {
    render(
      <PlayerSharesContext.Provider value={shares()}>
        <LocationEditor location={place('Duskward')} scope="world" allLocations={[]} npcs={[]} save={vi.fn()} remove={vi.fn()} />
      </PlayerSharesContext.Provider>,
    );
    expect(screen.queryByRole('button', { name: 'Hidden from players' })).toBeNull();
  });

  it('can’t share lore marked DM only', () => {
    render(
      <PlayerSharesContext.Provider value={shares()}>
        <LoreEditor entry={lore()} scope="campaign" save={vi.fn()} remove={vi.fn()} />
      </PlayerSharesContext.Provider>,
    );
    const share = () => screen.getByRole('button', { name: 'Hidden from players' }) as HTMLButtonElement;
    expect(share().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Not secret' }));
    expect(screen.getByRole('button', { name: 'DM only' })).toBeTruthy();
    expect(share().disabled).toBe(true);
  });
});
