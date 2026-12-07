// The handouts kept on a set of scenes, or the pictures kept on a session:
// loaded together, and added to, renamed or removed in place. A removal can be
// undone from its toast.

import { useCallback, useEffect, useState } from 'react';
import { useCampaign } from '../context/CampaignContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { useDeletedToast } from './useDeletedToast';
import { RESTORED_EVENT } from '../lib/trash';
import { Handouts } from '../lib/db';
import { uploadImage } from '../lib/images';
import { savePicture } from '../lib/pictureGeneration';
import type { Handout } from '../lib/database.types';

const titleFrom = (file: File) => file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 120);
const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Said when handouts are added from elsewhere (the assistant), so open galleries load them. */
const HANDOUTS_CHANGED = 'handouts-changed';
export const handoutsChanged = () => window.dispatchEvent(new Event(HANDOUTS_CHANGED));

/** Where a handout is kept: on a scene (its id), or on a session. */
export type HandoutHome = string | { session: string };

const homeFields = (home: HandoutHome) => (typeof home === 'string' ? { scene_id: home } : { scene_id: null, session_id: home.session });

/** The handouts on these scenes, or the pictures on a session. */
export function useHandouts(of: string[] | { session: string }) {
  const { selectedCampaignId } = useCampaign();
  const toast = useToast();
  const confirm = useConfirm();
  const deletedToast = useDeletedToast();
  const sessionId = Array.isArray(of) ? null : of.session;
  const key = Array.isArray(of) ? of.join(',') : '';
  const [handouts, setHandouts] = useState<Handout[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    let live = true;
    (sessionId ? Handouts.getBySession(sessionId) : Handouts.getByScenes(key ? key.split(',') : []))
      .then(h => { if (live) setHandouts(h); })
      .catch(() => { if (live) setHandouts([]); });
    return () => { live = false; };
  }, [key, sessionId, reloads]);

  // A handout restored by Undo or from Recently deleted shows up again, and so
  // does one the assistant adds.
  useEffect(() => {
    const reload = () => setReloads(n => n + 1);
    window.addEventListener(RESTORED_EVENT, reload);
    window.addEventListener(HANDOUTS_CHANGED, reload);
    return () => {
      window.removeEventListener(RESTORED_EVENT, reload);
      window.removeEventListener(HANDOUTS_CHANGED, reload);
    };
  }, []);

  const add = useCallback(async (home: HandoutHome, files: File[]) => {
    if (!selectedCampaignId || files.length === 0) return;
    setAdding(true);
    try {
      for (const file of files) {
        const image_path = await uploadImage(file);
        const saved = await Handouts.upsert({ campaign_id: selectedCampaignId, ...homeFields(home), title: titleFrom(file), image_path, sort_order: Date.now() % 2_000_000_000 });
        setHandouts(prev => [...(prev ?? []), saved]);
      }
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setAdding(false);
    }
  }, [selectedCampaignId, toast]);

  /** Keeps a generated picture as a new handout on the scene or session. Throws so the dialog can say why. */
  const addGenerated = useCallback(async (home: HandoutHome, picture: Blob, title: string) => {
    if (!selectedCampaignId) throw new Error('Pick a campaign first.');
    const image_path = await savePicture(picture);
    const saved = await Handouts.upsert({ campaign_id: selectedCampaignId, ...homeFields(home), title: title.trim().slice(0, 120) || 'Picture', image_path, sort_order: Date.now() % 2_000_000_000 });
    setHandouts(prev => [...(prev ?? []), saved]);
  }, [selectedCampaignId]);

  const rename = useCallback(async (h: Handout, title: string) => {
    if (title === h.title) return;
    setHandouts(prev => prev?.map(x => (x.id === h.id ? { ...x, title } : x)) ?? prev);
    try {
      await Handouts.upsert({
        id: h.id, campaign_id: h.campaign_id, scene_id: h.scene_id, ...(h.session_id ? { session_id: h.session_id } : {}),
        title, image_path: h.image_path, sort_order: h.sort_order,
      });
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  }, [toast]);

  const remove = useCallback(async (h: Handout) => {
    if (!(await confirm(`Remove “${h.title || 'this handout'}”?`))) return;
    setHandouts(prev => prev?.filter(x => x.id !== h.id) ?? prev);
    try {
      await Handouts.delete(h);
      deletedToast('Handout removed', 'handouts', h.id);
    } catch (e) {
      toast(errorMessage(e), 'error');
      setHandouts(prev => [...(prev ?? []), h]);
    }
  }, [confirm, toast, deletedToast]);

  return { handouts, adding, add, addGenerated, rename, remove };
}
