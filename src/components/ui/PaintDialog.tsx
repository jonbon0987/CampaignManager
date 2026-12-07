// Makes a picture for a record: say what it shows, pick a style, check which
// portraits and place pictures go along as references, then Generate, Try
// again until it's right, and Use this. Pictures are free (FLUX.2 on Cloudflare's free tier), so the
// limit is only how many a day.

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Modal } from '../Modal';
import { FormField } from '../FormField';
import { Button } from './Button';
import { ImageThumb } from './ImageThumb';
import { Select, Textarea } from './Input';
import { SegmentedControl } from './SegmentedControl';
import { usePictureSubjects } from '../../hooks/usePictureSubjects';
import { MAX_REFERENCES } from '../../lib/imageRequest';
import {
  BACKUP_NOTE, PICTURE_FRAMINGS, PICTURE_STYLES, findReferences, generatePicture, takesPlaces,
  type PictureBrief, type PictureFraming, type PictureStyleId, type PictureSubject,
} from '../../lib/pictureGeneration';

/** Prompts longer than this leave no room for the reference labels and style. */
const PROMPT_LIMIT = 1500;

export function PaintDialog({ title, brief, onUse, onClose }: {
  title: string;
  brief: PictureBrief;
  /** Keeps the picture; the dialog closes once it resolves. */
  onUse: (blob: Blob) => Promise<void>;
  onClose: () => void;
}) {
  const subjects = usePictureSubjects();
  const places = takesPlaces(brief.kind);
  const [prompt, setPrompt] = useState(brief.prompt.slice(0, PROMPT_LIMIT));
  const [style, setStyle] = useState<PictureStyleId>(brief.style);
  const [framing, setFraming] = useState<PictureFraming | undefined>(brief.framing);
  const [added, setAdded] = useState<string[]>([]);
  const [left, setLeft] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<{ blob: Blob; url: string; backup: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);
  const styleLabel = useId();
  const framingLabel = useId();

  // Which pictures go along: picked again as the description changes, less any left out.
  const chosen = useMemo(
    () => findReferences(prompt, [...added, ...brief.subjectIds], subjects.filter(p => !left.has(p.id)), brief.selfId, places),
    [prompt, added, brief.subjectIds, brief.selfId, subjects, left, places],
  );
  const others = subjects.filter(p => p.image && (places || p.kind !== 'location') && !chosen.includes(p));

  useEffect(() => () => {
    abort.current?.abort();
  }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  const generate = async () => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setError('');
    try {
      const { blob, backup } = await generatePicture({ prompt, style, shape: brief.shape, framing, subjects: chosen }, ctl.signal);
      if (!ctl.signal.aborted) setResult({ blob, url: URL.createObjectURL(blob), backup });
    } catch (e) {
      if (!ctl.signal.aborted) setError(e instanceof Error ? e.message : 'The picture couldn’t be made.');
    } finally {
      if (abort.current === ctl) setBusy(false);
    }
  };

  const use = async () => {
    if (!result) return;
    setSaving(true);
    setError('');
    try {
      await onUse(result.blob);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t keep that picture.');
      setSaving(false);
    }
  };

  const leaveOut = (p: PictureSubject) => {
    setLeft(prev => new Set(prev).add(p.id));
    setAdded(prev => prev.filter(id => id !== p.id));
  };
  const bringIn = (id: string) => {
    setLeft(prev => { const next = new Set(prev); next.delete(id); return next; });
    setAdded(prev => [...prev.filter(x => x !== id), id]);
  };

  return (
    <Modal isOpen onClose={onClose} title={title} size="wide" footer={(
      <div className="paint-foot">
        <span className="paint-fine">Free: about 60 pictures a day.</span>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={() => void generate()} disabled={busy || saving || !prompt.trim()}>
          {busy ? 'Painting…' : result ? 'Try again' : 'Generate'}
        </Button>
        <Button variant="primary" onClick={() => void use()} disabled={!result || busy || saving}>
          {saving ? 'Saving…' : 'Use this'}
        </Button>
      </div>
    )}>
      <div className="paint">
        <div className="paint-form">
          <FormField label="What it shows">
            <Textarea rows={5} value={prompt} maxLength={PROMPT_LIMIT} onChange={e => setPrompt(e.target.value)} disabled={busy} />
          </FormField>
          <div className="mb-4">
            <span className="cm-label" id={styleLabel}>Style</span>
            <SegmentedControl aria-labelledby={styleLabel} value={style} onChange={setStyle} disabled={busy}
              options={PICTURE_STYLES.map(s => ({ value: s.id, label: s.label }))} />
          </div>
          {framing && (
            <div className="mb-4">
              <span className="cm-label" id={framingLabel}>Framing</span>
              <SegmentedControl aria-labelledby={framingLabel} value={framing} onChange={setFraming} disabled={busy}
                options={PICTURE_FRAMINGS.map(f => ({ value: f.id, label: f.label }))} />
            </div>
          )}
          <div>
            <span className="cm-label">Reference pictures</span>
            <p className="paint-fine">
              {places
                ? `Portraits of the PCs and NPCs in the picture, and a picture of the place, so they keep their look. Up to ${MAX_REFERENCES}, one of them a place.`
                : `Portraits of the PCs and NPCs in the picture, so they keep their look. Up to ${MAX_REFERENCES}.`}
            </p>
            <ul className="paint-refs" aria-label="Reference pictures">
              {chosen.map(p => (
                <li key={p.id} className="paint-ref">
                  <ImageThumb path={p.image} />
                  <span>{p.name}</span>
                  <button type="button" className="paint-ref-x" onClick={() => leaveOut(p)} disabled={busy} aria-label={`Leave out ${p.name}`} title="Leave out">×</button>
                </li>
              ))}
              {chosen.length === 0 && (
                <li className="paint-fine">
                  {others.length ? `None. Name ${places ? 'someone or somewhere' : 'someone'}, or add them here.`
                    : places ? 'No PCs, NPCs or places have a picture yet.' : 'No PCs or NPCs have a portrait yet.'}
                </li>
              )}
            </ul>
            {chosen.length < MAX_REFERENCES && others.length > 0 && (
              <Select aria-label="Add a reference picture" value="" onChange={e => { if (e.target.value) bringIn(e.target.value); }} disabled={busy}>
                <option value="">{places ? '+ Add a character or place…' : '+ Add someone…'}</option>
                {others.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
            )}
          </div>
        </div>
        <div className={`paint-preview is-${brief.shape}`}>
          {result
            ? <img src={result.url} alt="The generated picture" />
            : <span className="img-slot-note">{busy ? 'Painting…' : 'The picture shows up here.'}</span>}
        </div>
      </div>
      {result?.backup && !busy && <p className="paint-fine paint-backup" role="status">{BACKUP_NOTE}</p>}
      {error && <p className="img-slot-error paint-error" role="alert">{error}</p>}
    </Modal>
  );
}
