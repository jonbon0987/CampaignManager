import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { makeCampaignContext, makeWorldContext, makeConfirm } from '../../test/contextMocks';
import { makeLocation, makeNPC } from '../../test/fixtures';

const h = vi.hoisted(() => ({
  campaign: { value: null as ReturnType<typeof makeCampaignContext> | null },
  world: { value: null as ReturnType<typeof makeWorldContext> | null },
  confirm: { value: null as ReturnType<typeof makeConfirm> | null },
}));
vi.mock('../../context/CampaignContext', () => ({ useCampaign: () => h.campaign.value }));
vi.mock('../../context/WorldContext', () => ({ useWorld: () => h.world.value }));
vi.mock('../../context/ConfirmContext', () => ({ useConfirm: () => h.confirm.value }));
vi.mock('../session/SessionHistory', () => ({ SessionHistory: () => null }));
vi.mock('../session/SessionUpdateBand', () => ({ SessionUpdateBand: () => null }));

import Locations from './Locations';

const cc = () => h.campaign.value!;

beforeEach(() => {
  h.campaign.value = makeCampaignContext();
  h.world.value = makeWorldContext();
  h.confirm.value = makeConfirm(true);
});

describe('Locations', () => {
  it('shows the one empty state and a top-level add button', () => {
    render(<Locations />);
    expect(screen.getByText(/No places yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add a place' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '+ Add location' })).toBeTruthy();
  });

  it('says so when a search finds no place', () => {
    h.campaign.value = makeCampaignContext({ locations: [makeLocation({ id: 'p', name: 'Saltmarsh', parent_id: null })] });
    render(<Locations />);
    fireEvent.change(screen.getByPlaceholderText(/Search/), { target: { value: 'nowhere' } });
    expect(screen.getByText('No places match.')).toBeTruthy();
  });

  it('adds a root landmark via the add button', () => {
    render(<Locations />);
    fireEvent.click(screen.getByRole('button', { name: '+ Add location' }));
    expect(cc().upsertLocation).toHaveBeenCalledWith(
      expect.objectContaining({ name: '', location_type: 'landmark', parent_id: null }),
    );
  });

  it('opens the world-import drawer from the header button', () => {
    const onImportFromWorld = vi.fn();
    render(<Locations onImportFromWorld={onImportFromWorld} />);
    fireEvent.click(screen.getByRole('button', { name: '⊕ Import location' }));
    expect(onImportFromWorld).toHaveBeenCalled();
  });

  it('renders the location tree and collapses a parent to hide its children', () => {
    h.campaign.value = makeCampaignContext({
      locations: [
        makeLocation({ id: 'p', name: 'Saltmarsh', parent_id: null, location_type: 'city' }),
        makeLocation({ id: 'c', name: 'The Docks', parent_id: 'p', location_type: 'landmark' }),
      ],
    });
    render(<Locations />);
    expect(screen.getByText('The Docks')).toBeTruthy(); // child visible while expanded

    fireEvent.click(screen.getByRole('button', { name: 'Collapse' })); // the caret
    expect(screen.queryByText('The Docks')).toBeNull();
  });

  it('works the tree from the keyboard: Right and Left open and close a row', () => {
    h.campaign.value = makeCampaignContext({
      locations: [
        makeLocation({ id: 'p', name: 'Saltmarsh', parent_id: null, location_type: 'city' }),
        makeLocation({ id: 'c', name: 'The Docks', parent_id: 'p', location_type: 'landmark' }),
      ],
    });
    render(<Locations />);
    const row = screen.getByRole('button', { name: /Saltmarsh/, expanded: true });
    expect(row.tabIndex).toBe(0);
    // The caret is for the mouse; the row is the one Tab stop.
    expect(screen.getByRole('button', { name: 'Collapse' }).tabIndex).toBe(-1);

    fireEvent.keyDown(row, { key: 'ArrowLeft' });
    expect(screen.queryByText('The Docks')).toBeNull();
    expect(row.getAttribute('aria-expanded')).toBe('false');
    fireEvent.keyDown(row, { key: 'ArrowRight' });
    expect(screen.getByText('The Docks')).toBeTruthy();
  });

  describe('adding NPCs to a place', () => {
    const setUp = (linkedNPCIds: string[], confirmed = true) => {
      h.confirm.value = makeConfirm(confirmed);
      h.campaign.value = makeCampaignContext({
        locations: [makeLocation({ id: 'p', name: 'Saltmarsh', parent_id: null })],
        npcs: [makeNPC({ id: 'n', name: 'Brenna', location_id: null })], linkedNPCIds,
        upsertNPC: vi.fn().mockResolvedValue(makeNPC({ id: 'new' })),
      });
      render(<Locations />);
      fireEvent.click(screen.getByRole('tab', { name: 'NPCs' }));
    };
    const pickBrenna = () => {
      fireEvent.click(screen.getByRole('button', { name: '+ Add an NPC' }));
      fireEvent.click(screen.getByRole('button', { name: /Brenna/ }));
    };

    it('places one of this campaign’s own without asking', async () => {
      setUp([]);
      pickBrenna();
      await waitFor(() => expect(cc().setNPCLocation).toHaveBeenCalledWith('n', 'p'));
      expect(h.confirm.value).not.toHaveBeenCalled();
    });

    it('asks before moving a canon NPC, and leaves them when told no', async () => {
      setUp(['n'], false);
      pickBrenna();
      await waitFor(() => expect(h.confirm.value).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/every campaign.*only in this campaign/) })));
      expect(cc().setNPCLocation).not.toHaveBeenCalled();
    });

    it('makes a new NPC who is found here', async () => {
      setUp([]);
      fireEvent.click(screen.getByRole('button', { name: '+ New NPC here' }));
      await waitFor(() => expect(cc().upsertNPC).toHaveBeenCalledWith(expect.objectContaining({ location_id: 'p' })));
    });
  });
});
