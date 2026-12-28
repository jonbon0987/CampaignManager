import { useId, type KeyboardEvent, type ReactNode } from 'react';

export interface EntityTab<K extends string> {
  key: K;
  label: string;
  /** Marks the tab as having something in it, so an empty one needn't be opened. */
  filled?: boolean;
}

/**
 * The tabs of an NPC's or a place's sheet, over the open one's panel. One Tab
 * stop; the arrow keys, Home and End move between them. The panel sits outside
 * any locked fieldset, so an imported entry's tabs can still be read.
 */
export function EntityTabs<K extends string>({ label, tabs, active, onChange, children }: {
  /** Names the row for screen readers, e.g. "NPC sheet". */
  label: string;
  tabs: readonly EntityTab<K>[];
  active: K;
  onChange: (key: K) => void;
  /** The open tab's contents. */
  children: ReactNode;
}) {
  const id = useId();

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = tabs.findIndex(t => t.key === active);
    const to = e.key === 'ArrowRight' ? (at + 1) % tabs.length
      : e.key === 'ArrowLeft' ? (at - 1 + tabs.length) % tabs.length
        : e.key === 'Home' ? 0
          : e.key === 'End' ? tabs.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    onChange(tabs[to].key);
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  };

  return (
    <>
      <div className="cm-subtabs ent-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
        {tabs.map(t => (
          // eslint-disable-next-line no-restricted-syntax -- a sheet tab, styled with its strip
          <button className={`cm-subtab${t.key === active ? ' is-active' : ''}`}
            key={t.key} type="button" role="tab" id={`${id}-${t.key}`} aria-controls={`${id}-panel`}
            aria-selected={t.key === active} tabIndex={t.key === active ? 0 : -1} onClick={() => onChange(t.key)}>
            {t.label}
            {t.filled && <span className="ent-tab-dot" title="Has notes" aria-hidden />}
          </button>
        ))}
      </div>
      <div className="ent-tabpanel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${active}`}>{children}</div>
    </>
  );
}
