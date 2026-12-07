import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { makeCampaignContext } from '../../test/contextMocks';
import { makeHook, makeModule, makeNPC, makeScene, makeSession, makeSubmodule } from '../../test/fixtures';
import type { Encounter, SessionPlan } from '../../lib/database.types';

const h = vi.hoisted(() => ({
  campaign: { value: null as Record<string, unknown> | null },
  open: vi.fn(),
  toast: vi.fn(),
}));
vi.mock('../../context/CampaignContext', () => ({ useCampaign: () => h.campaign.value }));
vi.mock('../../context/NavigationContext', () => ({ useOpenRecord: () => h.open }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => h.toast }));
// Handouts load from the database; Prep's tests are about the plan.
vi.mock('../../hooks/useHandouts', () => ({ useHandouts: () => ({ handouts: [], adding: false, add: vi.fn(), rename: vi.fn(), remove: vi.fn() }) }));
// The sheet itself is tested on its own.
vi.mock('./PrepSheet', () => ({
  PrepSheet: ({ session, onClose }: { session: { session_number: number }; onClose: () => void }) => (
    <div role="dialog" aria-label="Prep sheet">Sheet for {session.session_number}<button onClick={onClose}>Close sheet</button></div>
  ),
}));
vi.mock('../ui/SlashField', () => ({
  SlashField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Prep notes" value={value ?? ''} onChange={e => onChange(e.target.value)} />
  ),
}));

import { SessionPrep } from './SessionPrep';

const encounter = (id: string, name: string, status: Encounter['status'] = 'ready') =>
  ({ id, name, status, difficulty: 'hard' }) as unknown as Encounter;

const played = makeSession({ id: 's5', session_number: 5, status: 'done', title: 'The Docks', summary: 'Met **Brenna** at the docks.', hooks_notes: 'Who sent the letter?' });
const next = makeSession({ id: 's6', session_number: 6, status: 'planned' });

function renderPrep(plan: SessionPlan = {}, prepNotes: string | null = null) {
  const onPlan = vi.fn();
  const onPrepNotes = vi.fn();
  const onOpenSession = vi.fn();
  render(
    <SessionPrep session={next} sessions={[played, next]} plan={plan} prepNotes={prepNotes}
      onPlan={onPlan} onPrepNotes={onPrepNotes} onOpenSession={onOpenSession} />,
  );
  return { onPlan, onPrepNotes, onOpenSession };
}

beforeEach(() => {
  h.open.mockReset();
  h.campaign.value = makeCampaignContext({
    hooks: [
      makeHook({ id: 'h1', title: 'The Grey Hand’s Message', description: 'Sable Thorne wants the letter back.', state: 'active' }),
      makeHook({ id: 'h2', title: 'An old debt', state: 'resolved', is_active: false }),
    ],
    npcs: [makeNPC({ id: 'n1', name: 'Sable Thorne', role: 'Spymaster' }), makeNPC({ id: 'n2', name: 'Brenna Coldwater' })],
    encounters: [encounter('e1', 'Ambush at the Pier'), encounter('e2', 'Old fight', 'completed')],
  });
});

describe('SessionPrep', () => {
  describe('clocks', () => {
    const withClocks = () => {
      const upsertHook = vi.fn().mockResolvedValue(undefined);
      h.campaign.value = makeCampaignContext({
        upsertHook,
        encounters: [],
        hooks: [
          makeHook({ id: 'c1', title: 'The Tide Cult', state: 'seed', clock_size: 4, clock_filled: 3, clock_label: 'They raise the crown' }),
          makeHook({ id: 'c2', title: 'Long done', state: 'resolved', is_active: false, clock_size: 4, clock_filled: 1 }),
          makeHook({ id: 'c3', title: 'No clock', state: 'active' }),
        ],
      });
      return upsertHook;
    };

    it('asks about live threads with a clock, and no others', () => {
      withClocks();
      renderPrep();
      expect(screen.getByText(/Advance any clocks/)).toBeTruthy();
      expect(screen.getByText('They raise the crown')).toBeTruthy();
      expect(screen.queryByRole('group', { name: 'Clock on Long done' })).toBeNull();
      expect(screen.queryByRole('group', { name: 'Clock on No clock' })).toBeNull();
    });

    it('stays out of the way when no thread has a clock', () => {
      renderPrep();
      expect(screen.queryByText(/Advance any clocks/)).toBeNull();
    });

    it('filling the last segment wakes the thread and says so', async () => {
      const upsertHook = withClocks();
      renderPrep();
      fireEvent.click(screen.getByRole('button', { name: 'Clock on The Tide Cult: fill to 4 of 4' }));
      await vi.waitFor(() => expect(upsertHook).toHaveBeenCalledWith(expect.objectContaining({ id: 'c1', clock_filled: 4, state: 'active', is_active: true })));
      await vi.waitFor(() => expect(h.toast).toHaveBeenCalledWith('“They raise the crown” is full, so The Tide Cult is now Active.', 'success'));
    });
  });

  it('opens the prep sheet to print, and closes it', () => {
    renderPrep();
    expect(screen.queryByRole('dialog', { name: 'Prep sheet' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Print prep sheet' }));
    expect(screen.getByRole('dialog', { name: 'Prep sheet' }).textContent).toContain('Sheet for 6');
    fireEvent.click(screen.getByRole('button', { name: 'Close sheet' }));
    expect(screen.queryByRole('dialog', { name: 'Prep sheet' })).toBeNull();
  });

  it('recaps the previous played session, with what was left open', () => {
    const { onOpenSession } = renderPrep();
    expect(screen.getByText('Met Brenna at the docks.')).toBeTruthy();
    expect(screen.getByText('Who sent the letter?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Session 5 · The Docks' }));
    expect(onOpenSession).toHaveBeenCalledWith('s5');
  });

  it('adds a thread to the plan, offering only threads still open', () => {
    const { onPlan } = renderPrep({ encounter_ids: ['e1'] });
    fireEvent.click(screen.getByRole('button', { name: /Add a thread/ }));
    expect(screen.queryByText('An old debt')).toBeNull();
    fireEvent.click(screen.getByText('The Grey Hand’s Message'));
    expect(onPlan).toHaveBeenCalledWith({ encounter_ids: ['e1'], hook_ids: ['h1'] });
  });

  it('removes a picked encounter and opens one in Encounters', () => {
    const { onPlan } = renderPrep({ encounter_ids: ['e1'] });
    fireEvent.click(screen.getByRole('button', { name: 'Ambush at the Pier' }));
    expect(h.open).toHaveBeenCalledWith('combat', 'e1', 'encounter');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ambush at the Pier' }));
    expect(onPlan).toHaveBeenCalledWith({ encounter_ids: [] });
  });

  it('suggests NPCs named in the picked threads', () => {
    const { onPlan } = renderPrep({ hook_ids: ['h1'] });
    fireEvent.click(screen.getByRole('button', { name: /Sable Thorne/ }));
    expect(onPlan).toHaveBeenCalledWith({ hook_ids: ['h1'], npc_ids: ['n1'] });
    expect(screen.queryByRole('button', { name: /Brenna Coldwater/ })).toBeNull();
  });

  describe('adding a scene', () => {
    beforeEach(() => {
      h.campaign.value = makeCampaignContext({
        encounters: [],
        modules: [
          makeModule('m0', 'completed', { title: 'Prologue', chapter: '0' }),
          makeModule('m1', 'planned', { title: 'The Sunken Crown', chapter: '1' }),
          makeModule('m2', 'active', { title: 'Finish the Job', chapter: '2' }),
        ],
        submodules: [
          makeSubmodule('p-late', { module_id: 'm2', title: 'The Getaway', sort_order: 1 }),
          makeSubmodule('p-early', { module_id: 'm2', title: 'Arrival in Bildorahl', sort_order: 0 }),
          makeSubmodule('p-vault', { module_id: 'm1', title: 'The Vault' }),
          makeSubmodule('p-intro', { module_id: 'm0', title: 'Cold Open' }),
        ],
        scenes: [
          makeScene('sc-chase', { submodule_id: 'p-late', title: 'Rooftop Chase' }),
          makeScene('sc-shadow', { submodule_id: 'p-early', title: 'Ironjaw’s Shadow', sort_order: 1 }),
          makeScene('sc-spoils', { submodule_id: 'p-early', title: 'Offloading the Spoils', sort_order: 0 }),
          makeScene('sc-hesper', { submodule_id: 'p-early', title: 'Meeting with Hesper', sort_order: 2 }),
          makeScene('sc-door', { submodule_id: 'p-vault', title: 'The Drowned Door' }),
          makeScene('sc-tavern', { submodule_id: 'p-intro', title: 'A Quiet Tavern' }),
          makeScene('sc-lost', { submodule_id: 'p-missing', title: 'Loose Scene' }),
        ],
      });
    });

    const listed = () => screen.getAllByRole('group').filter(g => !g.getAttribute('aria-label')?.startsWith('Clock'))
      .map(g => [g.getAttribute('aria-label'), ...Array.from(g.querySelectorAll('[data-option]'), b => b.textContent)]);

    it('lists scenes under their module and part, in running order, the active module first', () => {
      renderPrep({ scene_ids: ['sc-hesper'] });
      fireEvent.click(screen.getByRole('button', { name: /Add a scene/ }));
      expect(listed()).toEqual([
        ['2. Finish the Job', 'Offloading the Spoils', 'Ironjaw’s Shadow', 'Rooftop Chase'],
        ['1. The Sunken Crown', 'The Drowned Door'],
        ['0. Prologue', 'A Quiet Tavern'],
        ['Other scenes', 'Loose Scene'],
      ]);
      // Part headings sit between the scenes, in the parts' own order.
      const active = screen.getByRole('group', { name: '2. Finish the Job' }).textContent ?? '';
      expect(active.indexOf('Arrival in Bildorahl')).toBeLessThan(active.indexOf('Offloading the Spoils'));
      expect(active.indexOf('The Getaway')).toBeGreaterThan(active.indexOf('Ironjaw’s Shadow'));
      expect(active).toContain('Active');
    });

    it('finds scenes by their part’s name, and adds the one picked', () => {
      const { onPlan } = renderPrep();
      fireEvent.click(screen.getByRole('button', { name: /Add a scene/ }));
      fireEvent.change(screen.getByPlaceholderText('Search…'), { target: { value: 'bildorahl' } });
      expect(listed()).toEqual([['2. Finish the Job', 'Offloading the Spoils', 'Ironjaw’s Shadow', 'Meeting with Hesper']]);
      fireEvent.click(screen.getByText('Ironjaw’s Shadow'));
      expect(onPlan).toHaveBeenCalledWith({ scene_ids: ['sc-shadow'] });
    });
  });

  it('shows how much of the prep is ready', () => {
    renderPrep({ hook_ids: ['h1'] }, 'Bring the map');
    expect(screen.getByText('2 of 5 ready')).toBeTruthy();
  });

  it('saves prep notes as typed, clearing to null', () => {
    const { onPrepNotes } = renderPrep({}, 'Old');
    fireEvent.change(screen.getByLabelText('Prep notes'), { target: { value: '' } });
    expect(onPrepNotes).toHaveBeenCalledWith(null);
  });
});
