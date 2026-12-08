import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import type { User } from '@supabase/supabase-js';
import { CampaignProvider, useCampaign } from './context/CampaignContext';
import { WorldProvider, useWorld } from './context/WorldContext';
import Overview from './components/tabs/Overview';
import SessionNotes from './components/tabs/SessionNotes';
import Characters from './components/tabs/Characters';
import Lore from './components/tabs/Lore';
import Locations from './components/tabs/Locations';
import Items from './components/tabs/Items';
import Threads from './components/tabs/Threads';
import Modules from './components/tabs/Modules';
import CombatView from './components/tabs/CombatView';
import Workbench from './components/Workbench';
import { useAIChat } from './hooks/useAIChat';
import { useCampaignAssistantBackend, useWorldAssistantBackend } from './hooks/assistantBackend';
import StatBlockPanel from './components/StatBlockPanel';
import ShortcutsOverlay from './components/ShortcutsOverlay';
import SettingsView from './components/tabs/SettingsView';
import { StatBlockPanelProvider, useStatBlockPanel } from './context/StatBlockPanelContext';
import { NavigationProvider } from './context/NavigationContext';
import { CampaignEntityRefProvider, WorldEntityRefProvider } from './context/EntityRefContext';
import { signInWithEmail, onAuthStateChange, resetPasswordForEmail, updatePassword } from './lib/auth';
import { ConfirmProvider } from './context/ConfirmContext';
import { ToastProvider } from './context/ToastContext';
import WorldOverview from './components/world/WorldOverview';
import { WorldNPCsView, WorldLocationsView, WorldLoreView, WorldCombatView, type WorldCombatSubView } from './components/world/WorldViews';
import WorldTimeline from './components/world/WorldTimeline';
import WorldImportDrawer from './components/world/WorldImportDrawer';
import WorldCreationGate from './components/world/WorldCreationGate';
import CampaignCreationGate from './components/world/CampaignCreationGate';
import CanvasLoading from './components/ui/CanvasLoading';
import { RecordingProvider } from './context/RecordingContext';
import { RecordingIndicator, StartRecordingModal } from './components/session/RecorderPanel';
import { ExportCampaignDialog } from './components/export/ExportCampaign';
import { ChroniclePipelineProvider } from './context/ChroniclePipelineContext';
import { PlayerShareProvider } from './context/PlayerShareContext';
import { ItemsProvider } from './context/ItemsContext';
import { playerPageToken } from './lib/playerPage';
import { PlayProvider, usePlay } from './context/PlayContext';
import { PlayStrip } from './components/play/PlayStrip';
import { PlayTools } from './components/play/PlayTools';
import { PartyStrip } from './components/play/PartyStrip';
import { StartSessionDialog } from './components/play/StartSessionDialog';
import { WrapUpDialog } from './components/play/WrapUpDialog';
import { useEndSession } from './components/play/useEndSession';
import AppSidebar from './components/shell/AppSidebar';
import AppTopbar from './components/shell/AppTopbar';
import CommandPalette from './components/shell/CommandPalette';
import QuickNote from './components/shell/QuickNote';
import { useMigrateScratchpad } from './components/shell/useMigrateScratchpad';
import { useCampaignPaletteItems, useWorldPaletteItems } from './components/shell/paletteItems';
import { useShellChrome, shellClass, railStyle } from './components/shell/useShellChrome';
import { RailResizer } from './components/shell/RailResizer';
import { useRouteSync, currentRoute } from './hooks/useRouteSync';
import { setRecentScope } from './lib/recent';
import { isShortRef, resolveRef, sameRef, type Route } from './lib/route';
import { useCampaignRouteRecords, useWorldRouteRecords } from './hooks/useRouteRecords';
import type { WorldTab } from './types/world';
import { Button } from './components/ui/Button';
import { Input } from './components/ui/Input';

// Tabs in a campaign. Ideas is kept for old links; it is now the Inbox column
// of the Threads board, and Settings opens from the sidebar's footer menu.
export type Tab = 'overview' | 'cast' | 'lore' | 'locations' | 'items' | 'threads' | 'ideas' | 'modules' | 'sessions' | 'combat' | 'settings';

// View options per tab — what the topbar segment control shows
const TAB_VIEW_OPTIONS: Partial<Record<Tab, { id: string; label: string }[]>> = {
  cast:     [{ id: 'list', label: 'Cast' }, { id: 'web', label: 'Relationship web' }],
  modules:  [{ id: 'list', label: 'List' }, { id: 'web', label: 'Web' }],
  combat:   [{ id: 'encounters', label: 'Encounters' }, { id: 'random', label: 'Random tables' }, { id: 'statblocks', label: 'Stat sheets' }],
  sessions: [{ id: 'log', label: 'Log' }, { id: 'timeline', label: 'Timeline' }],
};

const TAB_DEFAULT_VIEW: Partial<Record<Tab, string>> = {
  cast: 'list', modules: 'list', sessions: 'log', combat: 'encounters',
};

// The view a tab must be in to show a single record.
const LIST_VIEW: Partial<Record<Tab, string>> = {
  cast: 'list', modules: 'list', sessions: 'log',
};

const TAB_LABELS: Record<Tab, string> = {
  overview: 'Home', cast: 'Cast', lore: 'Lore', locations: 'Locations', items: 'Items',
  threads: 'Threads', ideas: 'Ideas', modules: 'Modules', sessions: 'Sessions',
  combat: 'Encounters', settings: 'Settings',
};

const WORLD_TAB_LABELS: Record<WorldTab, string> = {
  overview: 'Overview', lore: 'Lore', locations: 'Locations', npcs: 'Cast', combat: 'Encounters', timeline: 'Timeline',
};

/**
 * Ideas is the Threads board's Inbox now, Threads has one view, and prep is a
 * tab of each session rather than a view of its own; old links to any of them
 * land where they went.
 */
const normalizeTab = (tab: Tab, view?: string): { tab: Tab; view?: string } => {
  if (tab === 'ideas' || tab === 'threads') return { tab: 'threads' };
  if (tab === 'sessions' && view === 'prep') return { tab };
  return { tab, view };
};

const RAIL_OVERLAY_CLASS = 'cm-rail';

/** What to open for a record (and a module's part) the URL or a tab's memory names. */
const openTargetFor = (tab: Tab, rec: { id: string; sub?: string }) => ({ tab, id: rec.id, kind: rec.sub ? `submodule:${rec.sub}` : undefined });

// The address may name a world or campaign by a short id; these find the full one.
const fullWorldId = (worlds: { id: string }[], ref: string) => resolveRef(ref, worlds.map(w => w.id)) ?? ref;
const fullCampaignId = (worlds: { campaignIds: string[] }[], ref: string) => resolveRef(ref, worlds.flatMap(w => w.campaignIds)) ?? ref;

function AppInner() {
  const world = useWorld();
  // Where the URL says to start (a deep link or a refresh).
  const [initial] = useState(() => {
    const r = currentRoute();
    return r?.scope === 'campaign' ? { ...normalizeTab(r.tab, r.view), recordId: r.recordId, sub: r.sub } : null;
  });
  const [activeTab, setActiveTabState] = useState<Tab>(initial?.tab ?? 'overview');
  const [viewModes, setViewModes] = useState<Record<string, string>>(() => ({
    cast: 'list', modules: 'list', sessions: 'log',
    ...(initial?.view ? { [initial.tab]: initial.view } : {}),
  }));
  const chrome = useShellChrome({ hasNote: true });
  const [importOpen, setImportOpen] = useState(false);
  const [importType, setImportType] = useState('all');
  const [exportOpen, setExportOpen] = useState(false);
  // A record the user asked to open (search, Recent, a link). The destination
  // tab reads its id, selects that record, then clears the target.
  const [openTarget, setOpenTarget] = useState<{ tab: Tab; id: string; kind?: string } | null>(
    initial?.recordId ? { tab: initial.tab, id: initial.recordId, kind: initial.sub ? `submodule:${initial.sub}` : undefined } : null,
  );
  // The record the active tab reports showing (and a module's open part), for the URL.
  const [shownRecord, setShownRecord] = useState<{ tab: Tab; id: string; sub?: string } | null>(
    initial?.recordId ? { tab: initial.tab, id: initial.recordId, sub: initial.sub } : null,
  );
  // The record each tab last showed, so going back to a tab reopens it.
  const lastRecords = useRef(new Map<Tab, { id: string; sub?: string }>());

  const setActiveTab = useCallback((tab: Tab) => {
    const n = normalizeTab(tab);
    setActiveTabState(n.tab);
    if (n.view) setViewModes(prev => ({ ...prev, [n.tab]: n.view! }));
    const last = lastRecords.current.get(n.tab);
    if (last) setOpenTarget(openTargetFor(n.tab, last));
  }, []);

  const openRecord = useCallback((tab: Tab, id: string, kind?: string) => {
    setActiveTabState(tab);
    // Records only show in each tab's list view, not its web or timeline.
    const listView = LIST_VIEW[tab];
    if (listView) setViewModes(prev => ({ ...prev, [tab]: listView }));
    setOpenTarget({ tab, id, kind });
  }, []);
  const clearOpenTarget = useCallback(() => setOpenTarget(null), []);
  const setCombatView = useCallback((v: string) => setViewModes(prev => ({ ...prev, combat: v })), []);
  const openView = useCallback((tab: Tab, view?: string) => {
    setActiveTabState(tab);
    if (view) setViewModes(prev => ({ ...prev, [tab]: view }));
  }, []);

  const reportRecord = useCallback((tab: Tab, id: string | null, sub?: string | null) => {
    if (id) lastRecords.current.set(tab, { id, sub: sub ?? undefined });
    else lastRecords.current.delete(tab);
    setShownRecord(prev => {
      if (id) return prev?.tab === tab && prev.id === id && prev.sub === (sub ?? undefined) ? prev : { tab, id, sub: sub ?? undefined };
      return prev?.tab === tab ? null : prev;
    });
  }, []);

  const activeViewMode = viewModes[activeTab] ?? TAB_DEFAULT_VIEW[activeTab] ?? 'list';
  const setViewMode = (v: string) => setViewModes(prev => ({ ...prev, [activeTab]: v }));
  const { loading, error, selectedCampaign, selectedCampaignId, monsterStatblocks, setStatblockSpellcasting, loadModuleTree } = useCampaign();
  // A record the address names by a short id opens once it has loaded.
  const routeRecords = useCampaignRouteRecords();
  const target = openTarget && isShortRef(openTarget.id)
    ? (() => { const rec = routeRecords.record(openTarget.tab, openTarget.id); return rec ? { ...openTarget, id: rec.id } : null; })()
    : openTarget;
  const openIdFor = (tab: Tab) => (target?.tab === tab ? target.id : null);
  const { activeStatBlockId, closeStatBlock } = useStatBlockPanel();
  const chat = useAIChat(useCampaignAssistantBackend());
  const play = usePlay();
  // A session is in play while one is live; it survives a reload because the
  // status lives on the session.
  const runMode = !!play.live;

  useMigrateScratchpad();

  // Parts and scenes load a module at a time; the palette searches them all, so
  // the first time it opens in a campaign it loads the whole tree.
  const treeLoadedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!chrome.paletteOpen || !selectedCampaignId || treeLoadedFor.current === selectedCampaignId) return;
    treeLoadedFor.current = selectedCampaignId;
    loadModuleTree().catch(() => { treeLoadedFor.current = null; });
  }, [chrome.paletteOpen, selectedCampaignId, loadModuleTree]);
  useEffect(() => { setRecentScope(selectedCampaignId); }, [selectedCampaignId]);

  // Keep the URL on this campaign, tab, record and view, and follow Back.
  const route: Route | null = world.activeWorldId && world.activeCampaignId ? {
    scope: 'campaign',
    worldId: world.activeWorldId,
    campaignId: world.activeCampaignId,
    tab: activeTab,
    recordId: shownRecord?.tab === activeTab ? shownRecord.id : undefined,
    sub: shownRecord?.tab === activeTab ? shownRecord.sub : undefined,
    view: activeViewMode !== (TAB_DEFAULT_VIEW[activeTab] ?? 'list') ? activeViewMode : undefined,
  } : null;
  const shown = shownRecord?.tab === activeTab ? shownRecord : null;
  const routeNames = {
    world: world.activeWorld?.name,
    campaign: selectedCampaign?.name,
    record: shown ? routeRecords.record(activeTab, shown.id)?.name : undefined,
    sub: shown?.sub ? routeRecords.part(shown.sub)?.name : undefined,
  };
  useRouteSync(route, r => {
    if (!sameRef(r.worldId, world.activeWorldId ?? undefined)) world.setActiveWorldId(fullWorldId(world.worlds, r.worldId));
    if (r.scope === 'world') {
      world.setWorldTab(r.tab);
      if (r.recordId) world.setSelected(r.tab, r.recordId);
      return;
    }
    if (!sameRef(r.campaignId, world.activeCampaignId ?? undefined)) world.openCampaign(fullCampaignId(world.worlds, r.campaignId));
    const n = normalizeTab(r.tab, r.view);
    setActiveTabState(n.tab);
    setViewModes(prev => ({ ...prev, [n.tab]: n.view ?? TAB_DEFAULT_VIEW[n.tab] ?? 'list' }));
    setShownRecord(r.recordId ? { tab: n.tab, id: r.recordId, sub: r.sub } : null);
    if (r.recordId) setOpenTarget(openTargetFor(n.tab, { id: r.recordId, sub: r.sub }));
  }, routeNames);

  // Start session asks which session and whether to record; End checks, then
  // opens the session on its recap.
  const endSession = useEndSession(openRecord);
  const { openStart } = play;
  const toggleRun = useCallback(() => {
    if (runMode) void endSession();
    else openStart();
  }, [runMode, endSession, openStart]);

  // Brings a table tool into the rail, in front of the assistant or a stat sheet.
  // Play asks for it (an encounter run from its tab, the agenda strip), and the
  // shell clears whatever covers the rail.
  const { showTool, toolRequest } = play;
  useEffect(() => {
    if (!toolRequest) return;
    chrome.setAssistantOpen(false);
    closeStatBlock();
  // chrome's setters are stable
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolRequest, closeStatBlock]);

  const paletteHandlers = useMemo(() => ({
    openRecord,
    openView,
    runMode,
    toggleRun,
    openSessionTools: () => showTool('initiative'),
    openNote: chrome.openNote,
    openShortcuts: chrome.toggleShortcuts,
    openExport: () => setExportOpen(true),
    backToWorld: world.backToWorld,
  // chrome's openers are stable callbacks or plain setters
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [openRecord, openView, runMode, toggleRun, showTool, world.backToWorld]);
  const paletteItems = useCampaignPaletteItems(paletteHandlers);

  // One docked rail: a stat block when one is open, else the assistant, else
  // the table tools while a session is in play.
  const rail = activeStatBlockId
    ? <StatBlockPanel statblocks={monsterStatblocks} onSpellcasting={setStatblockSpellcasting} />
    : chrome.assistantOpen ? <Workbench open onClose={() => chrome.setAssistantOpen(false)} chat={chat} />
    : runMode ? <PlayTools /> : null;

  return (
    <NavigationProvider setActiveTab={setActiveTab} openRecord={openRecord} reportRecord={reportRecord}>
      <CampaignEntityRefProvider>
      <div className={shellClass({ collapsed: chrome.sidebarCollapsed, rail: !!rail, isMobile: chrome.isMobile, extra: runMode ? 'cm-run' : '' })} style={railStyle(chrome.railWidth)}>
        <AppSidebar
          scope="campaign"
          activeId={activeTab}
          onNavigate={id => setActiveTab(id as Tab)}
          collapsed={chrome.sidebarCollapsed}
          onToggleCollapsed={chrome.toggleSidebar}
          isMobile={chrome.isMobile}
          mobileOpen={chrome.mobileMenuOpen}
          onCloseMobile={chrome.closeMobileMenu}
          onOpenShortcuts={chrome.toggleShortcuts}
          campaignId={selectedCampaignId}
          onOpenRecent={openRecord}
          runMode={runMode}
          onToggleRun={toggleRun}
          onExport={() => setExportOpen(true)}
        />

        {/* Main column */}
        <div className="cm-main">
          <AppTopbar
            crumbs={[
              { label: world.activeWorld?.name ?? 'World', onClick: world.backToWorld },
              { label: selectedCampaign?.name ?? 'Campaign' },
              { label: TAB_LABELS[activeTab] },
            ]}
            isMobile={chrome.isMobile}
            onOpenMobileMenu={chrome.openMobileMenu}
            viewMode={activeViewMode}
            setViewMode={setViewMode}
            viewOptions={TAB_VIEW_OPTIONS[activeTab]}
            status={<RecordingIndicator onOpen={sessionId => (sessionId === play.live?.id ? showTool('record') : openRecord('sessions', sessionId))} />}
            onOpenPalette={chrome.openPalette}
            onToggleNote={chrome.toggleNote}
            noteOpen={chrome.noteOpen}
            onToggleAssistant={chrome.toggleAssistant}
            assistantOpen={chrome.assistantOpen}
          />

          <PlayStrip onShowTool={showTool} />
          <PartyStrip />

          <div className="cm-canvas">
            {error && (
              <div style={{ margin: '16px 28px', padding: '12px 16px', borderRadius: 'var(--radius)', fontSize: 'var(--fs-md)', backgroundColor: 'var(--red-bg)', color: 'var(--red)', border: '1px solid var(--red-line)' }}>
                Failed to load data: {error}
              </div>
            )}
            {loading ? (
              <CanvasLoading label="Loading campaign data…" />
            ) : (
              <>
                {activeTab === 'overview'  && <Overview onNavigate={setActiveTab} runMode={runMode} onToggleRun={toggleRun} />}
                {activeTab === 'cast'      && <Characters viewMode={viewModes.cast ?? 'list'} setViewMode={(v) => setViewModes(p => ({ ...p, cast: v }))} onImportFromWorld={() => { setImportType('npc'); setImportOpen(true); }} openId={openIdFor('cast')} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'lore'      && <Lore openId={openIdFor('lore')} onOpenConsumed={clearOpenTarget} onImportFromWorld={() => { setImportType('lore'); setImportOpen(true); }} />}
                {activeTab === 'items'     && <Items openId={openIdFor('items')} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'locations' && <Locations openId={openIdFor('locations')} onOpenConsumed={clearOpenTarget} onImportFromWorld={() => { setImportType('location'); setImportOpen(true); }} />}
                {activeTab === 'threads'   && <Threads openId={openIdFor('threads')} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'modules'   && <Modules viewMode={viewModes.modules ?? 'list'} setViewMode={(v) => setViewModes(p => ({ ...p, modules: v }))} openId={openIdFor('modules')} openSubmoduleId={target?.tab === 'modules' && target.kind?.startsWith('submodule:') ? target.kind.slice('submodule:'.length) : null} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'sessions'  && <SessionNotes viewMode={viewModes.sessions ?? 'log'} setViewMode={(v) => setViewModes(p => ({ ...p, sessions: v }))} openId={openIdFor('sessions')} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'combat'    && <CombatView view={viewModes.combat ?? 'encounters'} setView={setCombatView} onImportFromWorld={(type) => { setImportType(type); setImportOpen(true); }} openTarget={target?.tab === 'combat' ? target : null} onOpenConsumed={clearOpenTarget} />}
                {activeTab === 'settings'  && <SettingsView />}
              </>
            )}
          </div>
          <QuickNote open={chrome.noteOpen} onClose={chrome.closeNote} onOpenInbox={() => openView('threads')}
            onSessionNote={runMode ? play.addNote : undefined} sessionNumber={play.live?.session_number} />
        </div>

        {rail && (
          <div className={RAIL_OVERLAY_CLASS}>
            {!chrome.isMobile && <RailResizer width={chrome.railWidth} onResize={chrome.resizeRail} />}
            {rail}
          </div>
        )}

        <CommandPalette
          open={chrome.paletteOpen}
          onClose={chrome.closePalette}
          items={paletteItems}
          onAsk={q => { chrome.setAssistantOpen(true); void chat.sendMessage(q); }}
          onRolled={runMode ? play.logRoll : undefined}
          placeholder="Search the campaign, jump to a tab, create, roll 2d6, or ask…"
        />
        {play.startOpen && <StartSessionDialog />}
        {play.wrapFor && <WrapUpDialog />}
        {play.recordFor && <StartRecordingModal session={play.recordFor} onClose={() => { play.clearRecordFor(); showTool('record'); }} />}
        {exportOpen && <ExportCampaignDialog onClose={() => setExportOpen(false)} />}
        <ShortcutsOverlay open={chrome.shortcutsOpen} onClose={chrome.closeShortcuts} />
        <WorldImportDrawer
          open={importOpen}
          onClose={() => setImportOpen(false)}
          entityType={importType}
        />
      </div>
      </CampaignEntityRefProvider>
    </NavigationProvider>
  );
}

function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<'signin' | 'forgot' | 'forgot-sent'>('signin');

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('auto-login')) return;
    const e2eEmail = import.meta.env.VITE_E2E_USER_EMAIL as string | undefined;
    const e2ePassword = import.meta.env.VITE_E2E_USER_PASSWORD as string | undefined;
    if (!e2eEmail || !e2ePassword) {
      setError('auto-login: VITE_E2E_USER_EMAIL and VITE_E2E_USER_PASSWORD must be set in .env.local');
      return;
    }
    setLoading(true);
    signInWithEmail(e2eEmail, e2ePassword)
      .catch((err) => setError(err instanceof Error ? err.message : 'Auto-login failed.'))
      .finally(() => setLoading(false));
  }, []);

  async function handleEmailSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await signInWithEmail(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await resetPasswordForEmail(email);
      setMode('forgot-sent');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-8"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div className="text-center">
        <div className="text-display mb-4 select-none" style={{ color: 'var(--gold)' }}>❖</div>
        <h1
          className="text-h1 font-bold mb-2"
          style={{ color: 'var(--gold)', fontFamily: 'var(--display)' }}
        >
          DM Lair
        </h1>
        <p className="text-md" style={{ color: 'var(--ink-3)' }}>Where every campaign comes to life</p>
      </div>

      <div className="w-full max-w-sm flex flex-col gap-4" style={{ padding: '0 1rem' }}>
        {mode === 'signin' && (
          <form onSubmit={handleEmailSubmit} className="flex flex-col gap-3" data-testid="login-form">
            <Input
              type="email"
              placeholder="Email"
              aria-label="Email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              className="is-auth"
              data-testid="login-email"
            />
            <Input
              type="password"
              placeholder="Password"
              aria-label="Password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              className="is-auth"
              data-testid="login-password"
            />
            {error && <p className="text-xs" data-testid="login-error" style={{ color: 'var(--red)' }}>{error}</p>}
            <Button variant="primary" className="py-2" type="submit" disabled={loading} data-testid="login-submit">
              {loading ? '…' : 'Sign in'}
            </Button>
            <div className="text-center">
              <Button variant="link" type="button" onClick={() => { setError(''); setMode('forgot'); }}>
                Forgot password?
              </Button>
            </div>
          </form>
        )}

        {mode === 'forgot' && (
          <form onSubmit={handleForgotSubmit} className="flex flex-col gap-3">
            <p className="text-xs text-center" style={{ color: 'var(--ink-2)' }}>
              Enter your email and we'll send you a reset link.
            </p>
            <Input
              type="email"
              placeholder="Email"
              aria-label="Email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              className="is-auth"
            />
            {error && <p className="text-xs" style={{ color: 'var(--red)' }}>{error}</p>}
            <Button variant="primary" className="py-2" type="submit" disabled={loading}>
              {loading ? '…' : 'Send reset link'}
            </Button>
            <div className="text-center">
              <Button variant="link" type="button" onClick={() => { setError(''); setMode('signin'); }}>
                Back to sign in
              </Button>
            </div>
          </form>
        )}

        {mode === 'forgot-sent' && (
          <div className="flex flex-col gap-3 text-center">
            <p className="text-md" style={{ color: 'var(--ink)' }}>
              Check your email — a reset link is on its way.
            </p>
            <Button variant="link" className="self-center" type="button" onClick={() => { setError(''); setMode('signin'); }}>
              Back to sign in
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function SetNewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function handleSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      await updatePassword(password);
      setDone(true);
      setTimeout(onDone, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center gap-8"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div className="text-center">
        <div className="text-display mb-4 select-none" style={{ color: 'var(--gold)' }}>❖</div>
        <h1
          className="text-h1 font-bold mb-2"
          style={{ color: 'var(--gold)', fontFamily: 'var(--display)' }}
        >
          Set New Password
        </h1>
      </div>
      <div className="w-full max-w-sm flex flex-col gap-4" style={{ padding: '0 1rem' }}>
        {done ? (
          <p className="text-md text-center" style={{ color: 'var(--success)' }}>Password updated! Signing you in…</p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-3">
            <Input
              type="password"
              placeholder="New password"
              aria-label="New password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              minLength={6}
              className="is-auth"
            />
            <Input
              type="password"
              placeholder="Confirm new password"
              aria-label="Confirm new password"
              value={confirm}
              onChange={e => setConfirm(e.target.value)}
              required
              className="is-auth"
            />
            {error && <p className="text-xs" style={{ color: 'var(--red)' }}>{error}</p>}
            <Button variant="primary" className="py-2" type="submit" disabled={loading}>
              {loading ? '…' : 'Update password'}
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

const isWorldCombatView = (v: string | undefined): v is WorldCombatSubView => v === 'encounter' || v === 'random' || v === 'bestiary';

const WORLD_COMBAT_VIEWS: { id: WorldCombatSubView; label: string }[] = [
  { id: 'encounter', label: 'Encounters' }, { id: 'random', label: 'Random tables' }, { id: 'bestiary', label: 'Stat sheets' },
];

function WorldContent({ combatView, setCombatView }: { combatView: WorldCombatSubView; setCombatView: (v: WorldCombatSubView) => void }) {
  const { worldTab, entitiesLoading, activeWorldId } = useWorld();

  // Hold the view behind a loader while this world's entities are still fetching,
  // so tabs render with real data rather than briefly showing empty/stale state.
  if (activeWorldId && entitiesLoading) {
    return <CanvasLoading label="Loading world…" />;
  }

  switch (worldTab) {
    case 'overview': return <WorldOverview />;
    case 'npcs': return <WorldNPCsView />;
    case 'locations': return <WorldLocationsView />;
    case 'lore': return <WorldLoreView />;
    case 'combat': return <WorldCombatView view={combatView} setView={setCombatView} />;
    case 'timeline': return <WorldTimeline />;
    default: return <WorldOverview />;
  }
}

function WorldShell() {
  const world = useWorld();
  const chrome = useShellChrome({ hasNote: false });
  const chat = useAIChat(useWorldAssistantBackend());
  const [newCampaignOpen, setNewCampaignOpen] = useState(false);
  const [combatView, setCombatView] = useState<WorldCombatSubView>(() => {
    const r = currentRoute();
    return r?.scope === 'world' && isWorldCombatView(r.view) ? r.view : 'encounter';
  });

  // Keep the URL on this world, tab, record and view, and follow Back.
  const recordId = world.selected[world.worldTab];
  const route: Route | null = world.activeWorldId
    ? {
      scope: 'world', worldId: world.activeWorldId, tab: world.worldTab,
      recordId: world.worldTab === 'overview' || world.worldTab === 'timeline' ? undefined : recordId || undefined,
      view: world.worldTab === 'combat' && combatView !== 'encounter' ? combatView : undefined,
    }
    : null;
  const worldRecord = useWorldRouteRecords();
  useRouteSync(route, r => {
    if (!sameRef(r.worldId, world.activeWorldId ?? undefined)) world.setActiveWorldId(fullWorldId(world.worlds, r.worldId));
    if (r.scope === 'campaign') { world.openCampaign(fullCampaignId(world.worlds, r.campaignId)); return; }
    world.setWorldTab(r.tab);
    if (r.tab === 'combat') setCombatView(isWorldCombatView(r.view) ? r.view : 'encounter');
    if (r.recordId) world.setSelected(r.tab, r.recordId);
  }, { world: world.activeWorld?.name, record: route?.recordId ? worldRecord(world.worldTab, route.recordId)?.name : undefined });

  // A record the address named by a short id: swap in its full id once it has loaded.
  const { setSelected, worldTab } = world;
  useEffect(() => {
    if (!isShortRef(recordId)) return;
    const full = worldRecord(worldTab, recordId)?.id;
    if (full) setSelected(worldTab, full);
  }, [recordId, worldTab, worldRecord, setSelected]);

  const paletteHandlers = useMemo(() => ({
    openShortcuts: chrome.toggleShortcuts,
    openNewCampaign: () => setNewCampaignOpen(true),
    openCombat: (view: WorldCombatSubView, id: string) => { setCombatView(view); world.setWorldTab('combat'); world.setSelected('combat', id); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  const paletteItems = useWorldPaletteItems(paletteHandlers);

  // One docked rail: a stat sheet when one is open, else the assistant.
  const { activeStatBlockId } = useStatBlockPanel();
  const rail = activeStatBlockId
    ? <StatBlockPanel statblocks={world.worldStatblocks} onSpellcasting={world.setWorldStatblockSpellcasting} />
    : chrome.assistantOpen ? <Workbench open onClose={() => chrome.setAssistantOpen(false)} chat={chat} /> : null;

  return (
    <WorldEntityRefProvider>
    <div className={shellClass({ collapsed: chrome.sidebarCollapsed, rail: !!rail, isMobile: chrome.isMobile })} style={railStyle(chrome.railWidth)}>
      <AppSidebar
        scope="world"
        activeId={world.worldTab}
        onNavigate={id => world.setWorldTab(id as WorldTab)}
        collapsed={chrome.sidebarCollapsed}
        onToggleCollapsed={chrome.toggleSidebar}
        isMobile={chrome.isMobile}
        mobileOpen={chrome.mobileMenuOpen}
        onCloseMobile={chrome.closeMobileMenu}
        onOpenShortcuts={chrome.toggleShortcuts}
      />
      <div className="cm-main">
        <AppTopbar
          crumbs={[{ label: world.activeWorld?.name ?? 'World' }, { label: WORLD_TAB_LABELS[world.worldTab] }]}
          isMobile={chrome.isMobile}
          onOpenMobileMenu={chrome.openMobileMenu}
          onOpenPalette={chrome.openPalette}
          onToggleAssistant={chrome.toggleAssistant}
          assistantOpen={chrome.assistantOpen}
          viewOptions={world.worldTab === 'combat' ? WORLD_COMBAT_VIEWS : undefined}
          viewMode={combatView}
          setViewMode={v => setCombatView(v as WorldCombatSubView)}
        />
        <div className="cm-canvas">
          <WorldContent combatView={combatView} setCombatView={setCombatView} />
        </div>
      </div>
      {rail && (
        <div className={RAIL_OVERLAY_CLASS}>
          {!chrome.isMobile && <RailResizer width={chrome.railWidth} onResize={chrome.resizeRail} />}
          {rail}
        </div>
      )}
      <CommandPalette
        open={chrome.paletteOpen}
        onClose={chrome.closePalette}
        items={paletteItems}
        onAsk={q => { chrome.setAssistantOpen(true); void chat.sendMessage(q); }}
        placeholder="Search the world, jump to a tab, create, roll 2d6, or ask…"
      />
      <ShortcutsOverlay open={chrome.shortcutsOpen} onClose={chrome.closeShortcuts} scope="world" />
      {newCampaignOpen && createPortal(<CampaignCreationGate onClose={() => setNewCampaignOpen(false)} />, document.body)}
    </div>
    </WorldEntityRefProvider>
  );
}

function WorldRoot({ user }: { user: User }) {
  const world = useWorld();
  const { worlds, loading, activeCampaignId, activeWorldId } = world;
  // Apply the URL (a deep link or a refresh) once the worlds have loaded, before
  // either shell starts writing its own route back to it.
  const [routed, setRouted] = useState(false);
  useEffect(() => {
    if (loading || routed) return;
    const r = currentRoute();
    const worldId = r ? resolveRef(r.worldId, worlds.map(w => w.id)) : undefined;
    const target = worldId ? worlds.find(w => w.id === worldId) : null;
    if (r && target) {
      if (target.id !== activeWorldId) world.setActiveWorldId(target.id);
      const campaignId = r.scope === 'campaign' ? resolveRef(r.campaignId, target.campaignIds) : undefined;
      if (campaignId) {
        world.openCampaign(campaignId);
      } else if (r.scope === 'world') {
        world.setWorldTab(r.tab);
        if (r.recordId) world.setSelected(r.tab, r.recordId);
      }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRouted(true);
  }, [loading, routed, worlds, activeWorldId, world]);

  // Don't flash the gate while worlds are still loading from Supabase.
  if (loading || !routed) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink-3)' }}
      >
        Loading…
      </div>
    );
  }

  // Zero worlds → block the whole app until the user creates their first one.
  // createWorld() flips worlds 0 → 1, so this re-renders and falls through to
  // WorldShell, landing the user on the new (now-existing) World Overview.
  if (worlds.length === 0) {
    return <WorldCreationGate user={user} />;
  }

  if (activeCampaignId) {
    return (
      <CampaignProvider campaignId={activeCampaignId} worldId={activeWorldId || undefined}>
        <StatBlockPanelProvider>
          <RecordingProvider userId={user.id}>
            <PlayProvider>
              <ChroniclePipelineProvider>
                <PlayerShareProvider campaignId={activeCampaignId}>
                  <ItemsProvider campaignId={activeCampaignId}>
                    <AppInner />
                  </ItemsProvider>
                </PlayerShareProvider>
              </ChroniclePipelineProvider>
            </PlayProvider>
          </RecordingProvider>
        </StatBlockPanelProvider>
      </CampaignProvider>
    );
  }

  return <StatBlockPanelProvider><WorldShell /></StatBlockPanelProvider>;
}

// The players' read-only page (/p/<token>) needs no sign-in, and renders in
// place of the DM's app. Its code is fetched only when a player link is opened.
const PlayerPage = lazy(() => import('./components/player/PlayerPage'));

export default function App() {
  const token = playerPageToken(window.location.pathname);
  if (token) {
    return (
      <Suspense fallback={<div className="pp-status">Opening…</div>}>
        <PlayerPage token={token} />
      </Suspense>
    );
  }
  return <DmApp />;
}

function DmApp() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChange((u, event) => {
      setUser(u);
      setLoading(false);
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
      }
    });
    return unsubscribe;
  }, []);

  if (loading) {
    return (
      <div
        className="min-h-screen flex items-center justify-center"
        style={{ backgroundColor: 'var(--bg)', color: 'var(--ink-3)' }}
      >
        Loading…
      </div>
    );
  }

  if (passwordRecovery && user) {
    return <SetNewPasswordScreen onDone={() => setPasswordRecovery(false)} />;
  }

  if (!user) return <LoginScreen />;

  return (
    <ToastProvider>
      <ConfirmProvider>
        <WorldProvider>
          <WorldRoot user={user} />
        </WorldProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
