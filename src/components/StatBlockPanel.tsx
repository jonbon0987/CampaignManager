import { useStatBlockPanel } from '../context/StatBlockPanelContext';
import { StatBlockBody } from './tabs/CreatureStatblocks';
import { isStatBlockEmpty } from '../lib/statblocks';
import { getTypeStyle } from '../lib/theme';
import type { MonsterStatblock } from '../lib/database.types';
import type { Spellcasting } from '../lib/spellcasting';
import { IconButton } from './ui/IconButton';

/**
 * The one place a stat sheet is read, docked in the rail, in a campaign or the
 * world. Every "view stat sheet" opens it (useStatBlockPanel().openStatBlock).
 * `onSpellcasting` saves a spell use or slot ticked off here.
 */
export default function StatBlockPanel({ statblocks: monsterStatblocks, onSpellcasting }: {
  statblocks: MonsterStatblock[];
  onSpellcasting?: (id: string, next: Spellcasting) => void;
}) {
  const { activeStatBlockId, closeStatBlock } = useStatBlockPanel();

  const open = activeStatBlockId !== null;
  const statblock = activeStatBlockId
    ? (monsterStatblocks.find(m => m.id === activeStatBlockId) ?? null)
    : null;

  const ts = getTypeStyle(statblock?.creature_type ?? null);

  // Docked in the shell's right-hand rail (a full-screen sheet on a phone).
  if (!open) return null;

  return (
      <aside
        className="stat-block-panel cm-rail-panel"
        aria-label={statblock ? `Stat block: ${statblock.name}` : 'Stat block'}
        style={{
          height: '100%',
          backgroundColor: 'var(--bg)',
          borderLeft: '1px solid var(--rule)',
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
        }}
      >
      {/* Header */}
      <div
        style={{
          padding: '16px 20px',
          borderBottom: '1px solid var(--rule)',
          display: 'flex',
          alignItems: 'flex-start',
          gap: '10px',
          backgroundColor: 'var(--bg-2)',
        }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          {statblock ? (
            <>
              <div
                style={{
                  fontFamily: 'var(--display)',
                  fontWeight: 600,
                  fontSize: 'var(--fs-lg)',
                  color: 'var(--gold)',
                  lineHeight: '1.3',
                  marginBottom: '6px',
                }}
              >
                {statblock.name}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                <span
                  style={{
                    fontSize: 'var(--fs-label)',
                    padding: '1px 8px',
                    borderRadius: 'var(--radius)',
                    border: `1px solid ${ts.border}`,
                    backgroundColor: ts.bg,
                    color: ts.text,
                    textTransform: 'capitalize',
                  }}
                >
                  {statblock.creature_type ?? 'other'}
                </span>
                {statblock.challenge_rating && (
                  <span
                    style={{
                      fontSize: 'var(--fs-label)',
                      padding: '1px 8px',
                      borderRadius: 'var(--radius)',
                      backgroundColor: 'var(--chip-bg)',
                      color: 'var(--cr)',
                      border: '1px solid var(--chip-line)',
                    }}
                  >
                    CR {statblock.challenge_rating}
                  </span>
                )}
                {statblock.tags && (
                  <span style={{ fontSize: 'var(--fs-label)', color: 'var(--ink-3)', width: '100%' }}>{statblock.tags}</span>
                )}
              </div>
            </>
          ) : open ? (
            <div style={{ color: 'var(--accent)', fontSize: 'var(--fs-md)' }}>Stat sheet not found</div>
          ) : (
            <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-md)' }}>Stat Block</div>
          )}
        </div>
        <IconButton className="shrink-0" onClick={closeStatBlock} title="Close" aria-label="Close stat block">
          ✕
        </IconButton>
      </div>

      {/* Content */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
        }}
      >
        {statblock ? (
          <>
            <StatBlockBody m={statblock} onSpellcasting={onSpellcasting && (next => onSpellcasting(statblock.id, next))} />
            {isStatBlockEmpty(statblock) && (
              <p style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-md)', fontStyle: 'italic' }}>
                No content for this stat sheet yet.
              </p>
            )}
          </>
        ) : open ? (
          <p style={{ color: 'var(--accent)', fontSize: 'var(--fs-md)' }}>
            This stat sheet no longer exists. It may have been deleted.
          </p>
        ) : null}
      </div>

      {/* Footer hint */}
      {statblock && (
        <div
          style={{
            padding: '10px 20px',
            borderTop: '1px solid var(--rule-soft)',
            fontSize: 'var(--fs-label)',
            color: 'var(--ink-3)',
          }}
        >
          Edit this stat sheet under Encounters › Stat sheets.
        </div>
      )}
      </aside>
  );
}
