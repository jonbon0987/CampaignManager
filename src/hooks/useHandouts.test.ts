import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Handout } from '../lib/database.types';

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  confirm: vi.fn(),
  getByScenes: vi.fn(),
  getBySession: vi.fn(),
  upsert: vi.fn(),
  del: vi.fn(),
  upload: vi.fn(),
}));
vi.mock('../context/CampaignContext', () => ({ useCampaign: () => ({ selectedCampaignId: 'c1' }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => h.toast }));
vi.mock('../context/ConfirmContext', () => ({ useConfirm: () => h.confirm }));
vi.mock('../lib/db', () => ({ Handouts: { getByScenes: h.getByScenes, getBySession: h.getBySession, upsert: h.upsert, delete: h.del } }));
vi.mock('../lib/images', () => ({ uploadImage: h.upload }));
vi.mock('../lib/pictureGeneration', () => ({ savePicture: async () => 'u/made.webp' }));

import { handoutsChanged, useHandouts } from './useHandouts';

const letter: Handout = {
  id: 'h1', user_id: 'u', campaign_id: 'c1', scene_id: 's1', session_id: null, title: 'Letter', image_path: 'u/h1.webp',
  sort_order: 1, created_at: '', updated_at: '',
};
const fire: Handout = { ...letter, id: 'h2', scene_id: null, session_id: 'ses-4', title: 'The fire' };

async function loaded(sceneIds = ['s1']) {
  const hook = renderHook(() => useHandouts(sceneIds));
  await waitFor(() => expect(hook.result.current.handouts).not.toBeNull());
  return hook;
}

describe('useHandouts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.getByScenes.mockResolvedValue([letter]);
    h.upload.mockImplementation(async (f: File) => `u/${f.name}`);
    h.upsert.mockImplementation(async (x: Partial<Handout>) => ({ ...letter, id: `new-${x.title}`, ...x }));
    h.del.mockResolvedValue(undefined);
    h.confirm.mockResolvedValue(true);
  });

  it('loads the handouts on the scenes asked for', async () => {
    const { result } = await loaded(['s1', 's2']);
    expect(h.getByScenes).toHaveBeenCalledWith(['s1', 's2']);
    expect(result.current.handouts).toEqual([letter]);
  });

  it('uploads each file and titles it from the file name', async () => {
    const { result } = await loaded();
    const files = [new File(['a'], 'crypt-map_v2.png', { type: 'image/png' }), new File(['b'], 'seal.jpg', { type: 'image/jpeg' })];
    await act(() => result.current.add('s1', files));
    expect(h.upsert).toHaveBeenCalledWith(expect.objectContaining({ campaign_id: 'c1', scene_id: 's1', title: 'crypt map v2', image_path: 'u/crypt-map_v2.png' }));
    expect(h.upsert).toHaveBeenCalledWith(expect.objectContaining({ title: 'seal', image_path: 'u/seal.jpg' }));
    expect(result.current.handouts?.map(x => x.title)).toEqual(['Letter', 'crypt map v2', 'seal']);
    expect(result.current.adding).toBe(false);
  });

  it('says so when an upload fails', async () => {
    h.upload.mockRejectedValue(new Error('Too big'));
    const { result } = await loaded();
    await act(() => result.current.add('s1', [new File(['a'], 'a.png', { type: 'image/png' })]));
    expect(h.toast).toHaveBeenCalledWith('Too big', 'error');
    expect(result.current.handouts).toEqual([letter]);
    expect(result.current.adding).toBe(false);
  });

  it('renames in place, and only when the title changed', async () => {
    const { result } = await loaded();
    await act(() => result.current.rename(letter, 'Letter'));
    expect(h.upsert).not.toHaveBeenCalled();
    await act(() => result.current.rename(letter, 'The ransom letter'));
    expect(h.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'h1', title: 'The ransom letter', image_path: 'u/h1.webp' }));
    expect(result.current.handouts?.[0].title).toBe('The ransom letter');
  });

  it('removes a handout once confirmed, and puts it back if the delete fails', async () => {
    const { result } = await loaded();
    h.confirm.mockResolvedValueOnce(false);
    await act(() => result.current.remove(letter));
    expect(h.del).not.toHaveBeenCalled();
    expect(result.current.handouts).toEqual([letter]);

    await act(() => result.current.remove(letter));
    expect(h.confirm).toHaveBeenCalledWith(expect.stringMatching(/Remove “Letter”\?/));
    expect(h.del).toHaveBeenCalledWith(letter);
    expect(h.toast).toHaveBeenCalledWith('Handout removed', 'success', expect.objectContaining({ label: 'Undo' }));
    expect(result.current.handouts).toEqual([]);

    h.getByScenes.mockResolvedValue([letter]);
    h.del.mockRejectedValue(new Error('Offline'));
    const again = await loaded(['s9']);
    await act(() => again.result.current.remove(letter));
    expect(h.toast).toHaveBeenCalledWith('Offline', 'error');
    expect(again.result.current.handouts).toEqual([letter]);
  });

  describe('on a session', () => {
    beforeEach(() => { h.getBySession.mockResolvedValue([fire]); });

    async function onSession() {
      const hook = renderHook(() => useHandouts({ session: 'ses-4' }));
      await waitFor(() => expect(hook.result.current.handouts).not.toBeNull());
      return hook;
    }

    it('loads the pictures kept on the session', async () => {
      const { result } = await onSession();
      expect(h.getBySession).toHaveBeenCalledWith('ses-4');
      expect(h.getByScenes).not.toHaveBeenCalled();
      expect(result.current.handouts).toEqual([fire]);
    });

    it('keeps uploads and generated pictures on the session, not a scene', async () => {
      const { result } = await onSession();
      await act(() => result.current.add({ session: 'ses-4' }, [new File(['a'], 'smoke.png', { type: 'image/png' })]));
      expect(h.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ campaign_id: 'c1', scene_id: null, session_id: 'ses-4', title: 'smoke' }));
      await act(() => result.current.addGenerated({ session: 'ses-4' }, new Blob(['x']), 'Kutter at the door'));
      expect(h.upsert).toHaveBeenLastCalledWith(expect.objectContaining({ scene_id: null, session_id: 'ses-4', title: 'Kutter at the door', image_path: 'u/made.webp' }));
    });

    it('keeps a renamed picture on its session', async () => {
      const { result } = await onSession();
      await act(() => result.current.rename(fire, 'The tavern burns'));
      expect(h.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'h2', session_id: 'ses-4', title: 'The tavern burns' }));
    });

    it('loads again when the assistant adds one', async () => {
      await onSession();
      expect(h.getBySession).toHaveBeenCalledTimes(1);
      act(() => handoutsChanged());
      await waitFor(() => expect(h.getBySession).toHaveBeenCalledTimes(2));
    });
  });

  it('renames a scene’s handout without touching the session link', async () => {
    const { result } = await loaded();
    await act(() => result.current.rename(letter, 'The ransom letter'));
    expect(h.upsert.mock.calls[0][0]).not.toHaveProperty('session_id');
  });
});
