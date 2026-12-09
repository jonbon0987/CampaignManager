/* ============================================================================
 * ImportSource.tsx  —  src/components/world/ImportSource.tsx
 *
 * What the world and campaign creation gates import from: a file, or a link to
 * a Google Doc. ImportDrop is the first step (pick one); ImportChip names the
 * picked document on the steps after it. Styles live in firstWorldGate.css.
 * ========================================================================== */

import { useId, useRef, useState } from 'react';
import {
  importSizeError, parseGoogleDocsUrl, MAX_IMPORT_LABEL, type ImportSource,
} from '../../lib/documentImport';
import { isActivateKey } from '../../lib/activate';
import { Button } from '../ui/Button';

function prettySize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Drop or browse for a file, or attach a Google Doc by its link. Only picks: nothing is read yet. */
export function ImportDrop({ onPick }: { onPick: (source: ImportSource) => void }) {
  const [link, setLink] = useState('');
  const [err, setErr] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const linkId = useId();

  const pickFile = (f: File) => {
    const sizeError = importSizeError(f);
    if (sizeError) { setErr(sizeError); return; } // reject up front — stay on this step
    onPick(f);
  };

  const pickLink = () => {
    if (!link.trim()) return;
    try { onPick(parseGoogleDocsUrl(link)); }
    catch (e) { setErr(e instanceof Error ? e.message : 'That link didn’t work.'); }
  };

  return (
    <>
      <input ref={fileRef} type="file" accept=".pdf,.docx,.md,.txt" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) pickFile(f); e.target.value = ''; }} />
      <div
        className={'fwg-drop' + (dragging ? ' is-drag' : '')}
        role="button"
        tabIndex={0}
        onClick={() => fileRef.current?.click()}
        onKeyDown={e => { if (isActivateKey(e)) fileRef.current?.click(); }}
        onDragOver={e => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => {
          e.preventDefault(); setDragging(false);
          const f = e.dataTransfer.files?.[0]; if (f) pickFile(f);
        }}
      >
        <div className="fwg-drop-glyph" aria-hidden="true">❦{'︎'}</div>
        <div className="fwg-drop-title">Drop a file here, or <span style={{ color: 'var(--gold)' }}>browse</span></div>
        <div className="fwg-drop-sub">PDF · DOCX · MARKDOWN · TXT · MAX {MAX_IMPORT_LABEL}</div>
      </div>

      <div className="fwg-or">or</div>

      <label className="fwg-label" htmlFor={linkId}>Google Doc link</label>
      <div className="fwg-link-row">
        <input id={linkId} className="fwg-inp" type="url" value={link}
          onChange={e => { setLink(e.target.value); setErr(''); }}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); pickLink(); } }}
          placeholder="https://docs.google.com/document/d/…" />
        <Button variant="secondary" size="lg" disabled={!link.trim()} onClick={pickLink}>Attach</Button>
      </div>
      <div className="fwg-hint">The doc has to be shared as “Anyone with the link” so we can read it.</div>

      {err && <div className="fwg-error" role="alert">{err}</div>}
    </>
  );
}

/** The picked document. A Google Doc shows its link until it's been read, then its own `title`. */
export function ImportChip({ source, title, read = false }: { source: ImportSource; title?: string; read?: boolean }) {
  const isFile = source instanceof File;
  const name = isFile ? source.name : title || source.payload.replace(/^https?:\/\//, '');
  return (
    <div className="fwg-file-chip">
      <span className="fwg-file-chip-glyph" aria-hidden="true">❦{'︎'}</span>
      <span className="fwg-file-chip-name" title={name}>{name}</span>
      {read
        ? <span className="fwg-file-chip-read">✓ read</span>
        : <span className="fwg-file-chip-size">{isFile ? prettySize(source.size) : 'Google Doc'}</span>}
    </div>
  );
}
