import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

const h = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), confirm: vi.fn(), generate: vi.fn(), save: vi.fn() }));
vi.mock('../../context/ConfirmContext', () => ({ useConfirm: () => h.confirm }));
vi.mock('../../lib/db', () => ({ EntityImages: { remove: h.remove } }));
vi.mock('../../lib/images', () => ({ IMAGE_ACCEPT: 'image/png', uploadImage: h.upload }));
vi.mock('../../hooks/useImageUrl', () => ({ useImageUrl: (p: string | null) => (p ? `https://signed/${p}` : null) }));
vi.mock('../../lib/apiClient', () => ({ authHeaders: async () => ({}) }));
vi.mock('../../lib/pictureGeneration', async importOriginal => ({
  ...await importOriginal<typeof import('../../lib/pictureGeneration')>(),
  generatePicture: h.generate,
  savePicture: h.save,
}));

import { ImageSlot } from './ImageSlot';
import type { PictureBrief } from '../../lib/pictureGeneration';

const file = new File(['x'], 'face.png', { type: 'image/png' });
const pick = () => fireEvent.change(screen.getByLabelText('Upload a portrait'), { target: { files: [file] } });

describe('ImageSlot', () => {
  beforeEach(() => {
    h.upload.mockReset().mockResolvedValue('u/new.webp');
    h.remove.mockReset().mockResolvedValue(undefined);
    h.confirm.mockReset().mockResolvedValue(true);
  });

  it('uploads a picked picture and sets its path', async () => {
    const onChange = vi.fn();
    render(<ImageSlot path={null} onChange={onChange} label="Portrait" />);
    expect(screen.getByRole('button', { name: '+ Portrait' })).toBeTruthy();
    pick();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('u/new.webp'));
    expect(h.upload).toHaveBeenCalledWith(file);
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('replacing a picture removes the old one from storage', async () => {
    const onChange = vi.fn();
    render(<ImageSlot path="u/old.webp" onChange={onChange} label="Portrait" />);
    pick();
    await waitFor(() => expect(onChange).toHaveBeenCalledWith('u/new.webp'));
    expect(h.remove).toHaveBeenCalledWith(['u/old.webp']);
  });

  it('removing a picture asks first, then clears the path and deletes the file', async () => {
    const onChange = vi.fn();
    render(<ImageSlot path="u/old.webp" onChange={onChange} label="Portrait" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
    expect(h.confirm).toHaveBeenCalledWith(expect.stringMatching(/Remove the portrait\?/));
    expect(h.remove).toHaveBeenCalledWith(['u/old.webp']);
  });

  it('keeps the picture when the removal is cancelled', async () => {
    h.confirm.mockResolvedValue(false);
    const onChange = vi.fn();
    render(<ImageSlot path="u/old.webp" onChange={onChange} label="Portrait" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(h.confirm).toHaveBeenCalled());
    expect(onChange).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('says why an upload failed and keeps the picture it had', async () => {
    h.upload.mockRejectedValue(new Error('That isn’t an image the app can keep.'));
    const onChange = vi.fn();
    render(<ImageSlot path="u/old.webp" onChange={onChange} label="Portrait" />);
    pick();
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn’t an image/);
    expect(onChange).not.toHaveBeenCalled();
    expect(h.remove).not.toHaveBeenCalled();
  });

  it('a locked record shows its picture but offers no changes', () => {
    const { rerender } = render(<ImageSlot path="u/old.webp" onChange={vi.fn()} label="Portrait" disabled />);
    expect(screen.queryByRole('button', { name: 'Replace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    rerender(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" disabled />);
    expect((screen.getByRole('button', { name: '+ Portrait' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('clicking the picture shows it full-screen until Esc', () => {
    render(<ImageSlot path="u/map.webp" onChange={vi.fn()} label="Map" shape="wide" />);
    fireEvent.click(screen.getByRole('button', { name: 'View the map' }));
    const box = screen.getByRole('dialog', { name: 'Map' });
    expect(box.querySelector('img')?.getAttribute('src')).toBe('https://signed/u/map.webp');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  describe('Generate', () => {
    const brief: PictureBrief = { kind: 'npc', prompt: 'Portrait of Vex, fence.', style: 'painted', shape: 'portrait', framing: 'close', selfId: 'n1', subjectIds: [] };
    beforeEach(() => {
      h.generate.mockReset().mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }), used: [] });
      h.save.mockReset().mockResolvedValue('u/made.webp');
      vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:made'), revokeObjectURL: vi.fn() }));
    });

    it('is offered only when the slot can make a picture and isn’t locked', () => {
      const { rerender } = render(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" />);
      expect(screen.queryByRole('button', { name: '✦ Generate' })).toBeNull();
      rerender(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" generate={() => brief} />);
      expect(screen.getByRole('button', { name: '✦ Generate' })).toBeTruthy();
      rerender(<ImageSlot path="u/old.webp" onChange={vi.fn()} label="Portrait" generate={() => brief} />);
      expect(screen.getByRole('button', { name: 'Generate' })).toBeTruthy();
      rerender(<ImageSlot path="u/old.webp" onChange={vi.fn()} label="Portrait" generate={() => brief} disabled />);
      expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull();
    });

    it('makes a picture from the record’s description and sets it, removing the old one', async () => {
      const onChange = vi.fn();
      render(<ImageSlot path="u/old.webp" onChange={onChange} label="Portrait" generate={() => brief} />);
      fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
      expect((screen.getByRole('textbox', { name: 'What it shows' }) as HTMLTextAreaElement).value).toBe('Portrait of Vex, fence.');
      expect((screen.getByRole('button', { name: 'Use this' }) as HTMLButtonElement).disabled).toBe(true);

      fireEvent.click(within(screen.getByRole('dialog', { name: 'Generate a portrait' })).getByRole('button', { name: 'Generate' }));
      await waitFor(() => expect(screen.getByRole('img', { name: 'The generated picture' })).toBeTruthy());
      expect(h.generate).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Portrait of Vex, fence.', style: 'painted', shape: 'portrait' }), expect.anything());

      fireEvent.click(screen.getByRole('button', { name: 'Use this' }));
      await waitFor(() => expect(onChange).toHaveBeenCalledWith('u/made.webp'));
      expect(h.remove).toHaveBeenCalledWith(['u/old.webp']);
      expect(screen.queryByRole('dialog', { name: 'Generate a portrait' })).toBeNull();
    });

    it('frames a portrait head and shoulders unless Full body is picked', async () => {
      render(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" generate={() => brief} />);
      fireEvent.click(screen.getByRole('button', { name: '✦ Generate' }));
      const dialog = within(screen.getByRole('dialog', { name: 'Generate a portrait' }));
      expect(dialog.getByRole('radio', { name: 'Head and shoulders' }).getAttribute('aria-checked')).toBe('true');
      fireEvent.click(dialog.getByRole('radio', { name: 'Full body' }));
      fireEvent.click(dialog.getByRole('button', { name: 'Generate' }));
      await waitFor(() => expect(h.generate).toHaveBeenCalledWith(expect.objectContaining({ framing: 'full' }), expect.anything()));
    });

    it('offers no framing for a picture that isn’t a portrait', () => {
      render(<ImageSlot path={null} onChange={vi.fn()} label="Map" generate={() => ({ ...brief, kind: 'location', shape: 'wide', framing: undefined })} />);
      fireEvent.click(screen.getByRole('button', { name: '✦ Generate' }));
      expect(screen.queryByRole('radio', { name: 'Full body' })).toBeNull();
    });

    it('says when the backup model made the picture', async () => {
      h.generate.mockResolvedValue({ blob: new Blob(['png'], { type: 'image/png' }), used: [], backup: true });
      render(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" generate={() => brief} />);
      fireEvent.click(screen.getByRole('button', { name: '✦ Generate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
      expect((await screen.findByRole('status')).textContent).toMatch(/backup model made it/);
      expect((screen.getByRole('button', { name: 'Use this' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('says why a picture couldn’t be made and keeps the dialog open', async () => {
      h.generate.mockRejectedValue(new Error('Today’s free pictures are used up. They come back at 4:00 PM.'));
      render(<ImageSlot path={null} onChange={vi.fn()} label="Portrait" generate={() => brief} />);
      fireEvent.click(screen.getByRole('button', { name: '✦ Generate' }));
      fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
      expect((await screen.findByRole('alert')).textContent).toMatch(/used up/);
      expect(screen.getByRole('dialog', { name: 'Generate a portrait' })).toBeTruthy();
    });
  });
});
