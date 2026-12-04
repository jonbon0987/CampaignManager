// "Export campaign": the campaign as a file to keep, read or run from.
//   Campaign book (PDF)    the whole campaign as one document, a part per kind
//                          of record, with a cover, contents and page numbers.
//   Adventure module (PDF) chosen modules laid out like a published adventure,
//                          the assistant writing the connecting text.
//   Backup (.zip)          readable Markdown, campaign.json and the pictures.
// Shown in Campaign settings, and as a dialog from the sidebar menu and ⌘K.

import { useMemo, useState } from 'react';
import { useCampaign } from '../../context/CampaignContext';
import { useToast } from '../../context/ToastContext';
import type { ExportProgress } from '../../lib/campaignExport';
import type { PdfProgress, PdfRequest } from '../../lib/pdf/exportPdf';
import { ALL_SECTION_KEYS, SECTION_INFO, type SectionKey } from '../../lib/pdf/sectionInfo';
import type { Module } from '../../lib/database.types';
import { Modal } from '../Modal';
import { Button } from '../ui/Button';
import { SegmentedControl } from '../ui/SegmentedControl';

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

function zipProgressLabel(p: ExportProgress): string {
  if (p.step === 'records') return 'Gathering records…';
  if (p.step === 'pictures') return p.total ? `Fetching pictures, ${p.done ?? 0} of ${p.total}…` : 'Fetching pictures…';
  return 'Packing…';
}

function pdfProgressLabel(p: PdfProgress): string {
  if (p.step === 'records') return 'Gathering records…';
  if (p.step === 'writing') return 'The assistant is writing the introduction and transitions. This takes a minute or two…';
  if (p.step === 'pictures') return p.total ? `Fetching pictures, ${p.done ?? 0} of ${p.total}…` : 'Fetching pictures…';
  return 'Laying out the pages…';
}

const missingLine = (n: number) => `${n} picture${n === 1 ? '' : 's'} couldn’t be fetched and ${n === 1 ? 'is' : 'are'} missing from it.`;

type Format = 'book' | 'module' | 'zip';

const FORMATS: { value: Format; label: string }[] = [
  { value: 'book', label: 'Campaign book' },
  { value: 'module', label: 'Adventure module' },
  { value: 'zip', label: 'Backup (.zip)' },
];

type State =
  | { kind: 'idle' }
  | { kind: 'working'; label: string }
  | { kind: 'done'; fileName: string; size: number; pages?: number; warnings: string[] };

/** Modules in chapter order, then by title. */
const inChapterOrder = (modules: Module[]) => [...modules].sort((a, b) =>
  (a.chapter ?? '').localeCompare(b.chapter ?? '', undefined, { numeric: true })
  || (a.title ?? '').localeCompare(b.title ?? '', undefined, { sensitivity: 'base', numeric: true }));

function Check({ checked, onChange, label, hint, disabled }: {
  checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean;
}) {
  return (
    <label className="ex-check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
      <span>{label}{hint && <small>{hint}</small>}</span>
    </label>
  );
}

export function ExportCampaignPanel() {
  const { selectedCampaign, modules } = useCampaign();
  const toast = useToast();
  const [format, setFormat] = useState<Format>('book');
  const [state, setState] = useState<State>({ kind: 'idle' });
  const working = state.kind === 'working';

  // Choices for the PDFs
  const [sections, setSections] = useState<SectionKey[]>(ALL_SECTION_KEYS);
  const ordered = useMemo(() => inChapterOrder(modules ?? []), [modules]);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const moduleIds = ordered.filter(m => !unchecked.has(m.id)).map(m => m.id);
  const [useAssistant, setUseAssistant] = useState(true);
  const [dmNotes, setDmNotes] = useState(true);
  const [pictures, setPictures] = useState(true);

  const pick = (f: Format) => { setFormat(f); if (!working) setState({ kind: 'idle' }); };
  const toggleSection = (key: SectionKey, on: boolean) =>
    setSections(cur => (on ? ALL_SECTION_KEYS.filter(k => k === key || cur.includes(k)) : cur.filter(k => k !== key)));
  const toggleModule = (id: string, on: boolean) =>
    setUnchecked(cur => { const next = new Set(cur); if (on) next.delete(id); else next.add(id); return next; });

  const runZip = async () => {
    if (!selectedCampaign || working) return;
    setState({ kind: 'working', label: zipProgressLabel({ step: 'records' }) });
    try {
      // The zip code loads only when someone exports.
      const { exportCampaign, saveFile } = await import('../../lib/campaignExport');
      const out = await exportCampaign(selectedCampaign.id, progress => setState({ kind: 'working', label: zipProgressLabel(progress) }));
      saveFile(out.blob, out.fileName);
      setState({ kind: 'done', fileName: out.fileName, size: out.blob.size, warnings: out.missingPictures > 0 ? [missingLine(out.missingPictures)] : [] });
    } catch (e) {
      toast(`Couldn’t export: ${errorMessage(e)}`, 'error');
      setState({ kind: 'idle' });
    }
  };

  const runPdf = async (request: PdfRequest) => {
    if (!selectedCampaign || working) return;
    setState({ kind: 'working', label: pdfProgressLabel({ step: 'records' }) });
    try {
      // react-pdf and the fonts load only when someone makes a PDF.
      const [{ exportCampaignPdf }, { saveFile }] = await Promise.all([import('../../lib/pdf/exportPdf'), import('../../lib/saveFile')]);
      const out = await exportCampaignPdf(selectedCampaign.id, request, progress => setState({ kind: 'working', label: pdfProgressLabel(progress) }));
      saveFile(out.blob, out.fileName);
      const warnings = [
        ...(out.assistantError ? [`The assistant couldn’t write the connecting text (${out.assistantError}), so the module was made from your notes alone.`] : []),
        ...(out.missingPictures > 0 ? [missingLine(out.missingPictures)] : []),
      ];
      setState({ kind: 'done', fileName: out.fileName, size: out.blob.size, pages: out.pages, warnings });
    } catch (e) {
      toast(`Couldn’t make the PDF: ${errorMessage(e)}`, 'error');
      setState({ kind: 'idle' });
    }
  };

  const canRun = !!selectedCampaign && !working
    && (format !== 'book' || sections.length > 0)
    && (format !== 'module' || moduleIds.length > 0);

  const run = () => {
    if (format === 'zip') return void runZip();
    if (format === 'book') return void runPdf({ kind: 'book', sections, dmNotes, pictures });
    return void runPdf({ kind: 'module', moduleIds, useAssistant, dmNotes, pictures });
  };

  return (
    <div className="ex">
      <SegmentedControl aria-label="Export as" look="tray" fill options={FORMATS} value={format} onChange={pick} disabled={working} />

      {format === 'book' && (
        <>
          <p className="ex-note">
            The whole campaign as one PDF to read or print: a part for each kind of record, with a cover,
            a linked contents page, page numbers and bookmarks.
          </p>
          <fieldset className="ex-set">
            <legend>Parts</legend>
            <div className="ex-grid">
              {SECTION_INFO.map(s => (
                <Check key={s.key} label={s.title} hint={s.hint} checked={sections.includes(s.key)} disabled={working}
                  onChange={on => toggleSection(s.key, on)} />
              ))}
            </div>
            <p className="ex-hint">Parts with nothing in them are left out.</p>
          </fieldset>
        </>
      )}

      {format === 'module' && (
        <>
          <p className="ex-note">
            Your modules laid out like a published adventure, to run at the table: an introduction, a chapter
            per module with numbered scenes, read-aloud boxes and encounters where they happen, then appendices
            of the NPCs, places and stat blocks they use.
          </p>
          {ordered.length === 0 ? (
            <p className="ex-warn">This campaign has no modules yet.</p>
          ) : (
            <fieldset className="ex-set">
              <legend>Chapters</legend>
              <div className="ex-list">
                {ordered.map(m => (
                  <Check key={m.id} label={`${m.chapter ? `${m.chapter} · ` : ''}${m.title || 'Untitled module'}`}
                    checked={!unchecked.has(m.id)} disabled={working} onChange={on => toggleModule(m.id, on)} />
                ))}
              </div>
            </fieldset>
          )}
          <Check label="Let the assistant write the introduction and transitions" checked={useAssistant} disabled={working} onChange={setUseAssistant}
            hint="Background, hooks, chapter openings and how each scene leads to the next. Your own text is printed as you wrote it." />
        </>
      )}

      {format === 'zip' && (
        <p className="ex-note">
          A .zip to keep: the campaign as readable Markdown, one file per part (Party, Cast, Places, Sessions…),
          a <code>campaign.json</code> with every field of every record, and its pictures. Transcripts are included; audio isn’t.
        </p>
      )}

      {format !== 'zip' && (
        <div className="ex-options">
          <Check label="DM notes and secrets" checked={dmNotes} disabled={working} onChange={setDmNotes} />
          <Check label="Portraits, maps and handouts" checked={pictures} disabled={working} onChange={setPictures} />
        </div>
      )}

      <div className="ex-row">
        <Button variant="primary" size="sm" onClick={run} disabled={!canRun}>
          {working ? 'Exporting…' : format === 'zip' ? 'Download .zip' : 'Download PDF'}
        </Button>
        <span className="ex-status" role="status">
          {state.kind === 'working' && state.label}
          {state.kind === 'done' && `Saved ${state.fileName} (${state.pages ? `${state.pages} pages, ` : ''}${sizeLabel(state.size)}).`}
        </span>
      </div>
      {state.kind === 'done' && state.warnings.map(w => <p key={w} className="ex-warn">{w}</p>)}
    </div>
  );
}

export function ExportCampaignDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal isOpen onClose={onClose} title="Export campaign"
      footer={<div className="ex-foot"><Button variant="ghost" size="sm" onClick={onClose}>Close</Button></div>}>
      <ExportCampaignPanel />
    </Modal>
  );
}
