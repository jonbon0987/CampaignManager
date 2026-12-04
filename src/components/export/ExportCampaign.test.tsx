import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { makeCampaignContext, makeToast } from '../../test/contextMocks';

const h = vi.hoisted(() => ({
  campaign: { value: null as unknown },
  toast: vi.fn(),
  exportCampaign: vi.fn(),
  exportCampaignPdf: vi.fn(),
  saveFile: vi.fn(),
}));
vi.mock('../../context/CampaignContext', () => ({ useCampaign: () => h.campaign.value }));
vi.mock('../../context/ToastContext', () => ({ useToast: () => h.toast }));
vi.mock('../../lib/campaignExport', () => ({ exportCampaign: h.exportCampaign, saveFile: h.saveFile }));
vi.mock('../../lib/saveFile', () => ({ saveFile: h.saveFile }));
vi.mock('../../lib/pdf/exportPdf', () => ({ exportCampaignPdf: h.exportCampaignPdf }));

import { ExportCampaignDialog, ExportCampaignPanel } from './ExportCampaign';

beforeEach(() => {
  vi.clearAllMocks();
  h.toast = makeToast();
  h.campaign.value = makeCampaignContext({
    selectedCampaign: { id: 'c1', name: 'shadows' },
    modules: [
      { id: 'm2', chapter: '2', title: 'The Flooded Crypt' },
      { id: 'm1', chapter: '1', title: 'The Broken Seal' },
    ],
  });
});

/** Opens the panel on the zip. */
function renderZip() {
  render(<ExportCampaignPanel />);
  fireEvent.click(screen.getByRole('radio', { name: 'Backup (.zip)' }));
}

describe('ExportCampaignPanel: backup', () => {
  it('shows each step, then saves the zip and says how big it is', async () => {
    let finish!: () => void;
    const blob = new Blob(['x'.repeat(2048)]);
    h.exportCampaign.mockImplementation(async (_id: string, progress: (p: object) => void) => {
      progress({ step: 'pictures', done: 1, total: 3 });
      await new Promise<void>(r => { finish = r; });
      return { fileName: 'shadows-2026-11-02.zip', blob, pictures: 3, missingPictures: 0 };
    });
    renderZip();
    fireEvent.click(screen.getByRole('button', { name: 'Download .zip' }));
    expect(await screen.findByText('Fetching pictures, 1 of 3…')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Exporting…' }) as HTMLButtonElement).disabled).toBe(true);
    finish();
    expect(await screen.findByText('Saved shadows-2026-11-02.zip (2 KB).')).toBeTruthy();
    expect(h.exportCampaign).toHaveBeenCalledWith('c1', expect.any(Function));
    expect(h.saveFile).toHaveBeenCalledWith(blob, 'shadows-2026-11-02.zip');
  });

  it('says when pictures are missing from it', async () => {
    h.exportCampaign.mockResolvedValue({ fileName: 'a.zip', blob: new Blob(['x']), pictures: 1, missingPictures: 2 });
    renderZip();
    fireEvent.click(screen.getByRole('button', { name: 'Download .zip' }));
    expect(await screen.findByText('2 pictures couldn’t be fetched and are missing from it.')).toBeTruthy();
  });

  it('says so when the export fails, and lets the DM try again', async () => {
    h.exportCampaign.mockRejectedValue(new Error('offline'));
    renderZip();
    fireEvent.click(screen.getByRole('button', { name: 'Download .zip' }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Couldn’t export: offline', 'error'));
    expect(h.saveFile).not.toHaveBeenCalled();
    expect((screen.getByRole('button', { name: 'Download .zip' }) as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('ExportCampaignPanel: campaign book', () => {
  it('makes the book with the chosen parts and options, then says how long it is', async () => {
    const blob = new Blob(['%PDF'.repeat(600)]);
    h.exportCampaignPdf.mockImplementation(async (_id: string, _req: object, progress: (p: object) => void) => {
      progress({ step: 'layout' });
      return { blob, fileName: 'shadows-campaign-book-2026-12-03.pdf', pages: 24, missingPictures: 0 };
    });
    render(<ExportCampaignPanel />);
    fireEvent.click(screen.getByRole('checkbox', { name: /Lore/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'DM notes and secrets' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('Saved shadows-campaign-book-2026-12-03.pdf (24 pages, 2 KB).')).toBeTruthy();
    const req = h.exportCampaignPdf.mock.calls[0][1];
    expect(req).toMatchObject({ kind: 'book', dmNotes: false, pictures: true });
    expect(req.sections).not.toContain('lore');
    expect(req.sections).toContain('cast');
    expect(h.saveFile).toHaveBeenCalledWith(blob, 'shadows-campaign-book-2026-12-03.pdf');
  });

  it('won’t make a book with no parts', () => {
    render(<ExportCampaignPanel />);
    for (const box of screen.getAllByRole('checkbox')) if ((box as HTMLInputElement).checked && !/DM notes|Portraits/.test(box.parentElement!.textContent!)) fireEvent.click(box);
    expect((screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('ExportCampaignPanel: adventure module', () => {
  it('lists the modules in chapter order and sends the chosen ones', async () => {
    h.exportCampaignPdf.mockResolvedValue({ blob: new Blob(['x']), fileName: 'seal-module.pdf', pages: 9, missingPictures: 0 });
    render(<ExportCampaignPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Adventure module' }));
    const names = screen.getAllByRole('checkbox').map(b => b.parentElement!.textContent);
    expect(names.slice(0, 2)).toEqual(['1 · The Broken Seal', '2 · The Flooded Crypt']);
    fireEvent.click(screen.getByRole('checkbox', { name: '2 · The Flooded Crypt' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await screen.findByText(/Saved seal-module.pdf/);
    expect(h.exportCampaignPdf.mock.calls[0][1]).toEqual({ kind: 'module', moduleIds: ['m1'], useAssistant: true, dmNotes: true, pictures: true });
  });

  it('says when the assistant couldn’t write, and that the module was made anyway', async () => {
    h.exportCampaignPdf.mockResolvedValue({ blob: new Blob(['x']), fileName: 'a.pdf', pages: 3, missingPictures: 1, assistantError: 'rate limited' });
    render(<ExportCampaignPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Adventure module' }));
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    expect(await screen.findByText('The assistant couldn’t write the connecting text (rate limited), so the module was made from your notes alone.')).toBeTruthy();
    expect(screen.getByText('1 picture couldn’t be fetched and is missing from it.')).toBeTruthy();
  });

  it('says so when the campaign has no modules', () => {
    h.campaign.value = makeCampaignContext({ selectedCampaign: { id: 'c1', name: 'shadows' }, modules: [] });
    render(<ExportCampaignPanel />);
    fireEvent.click(screen.getByRole('radio', { name: 'Adventure module' }));
    expect(screen.getByText('This campaign has no modules yet.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Download PDF' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says so when the PDF fails', async () => {
    h.exportCampaignPdf.mockRejectedValue(new Error('offline'));
    render(<ExportCampaignPanel />);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(h.toast).toHaveBeenCalledWith('Couldn’t make the PDF: offline', 'error'));
  });
});

describe('ExportCampaignDialog', () => {
  it('opens with the panel and closes', () => {
    const onClose = vi.fn();
    render(<ExportCampaignDialog onClose={onClose} />);
    expect(screen.getByText('Export campaign')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download PDF' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
