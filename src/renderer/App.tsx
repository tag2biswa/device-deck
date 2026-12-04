import {
  CarFront,
  Columns2,
  Cpu,
  FileBarChart2,
  FolderOpen,
  LayoutDashboard,
  Package,
  Settings,
  Smartphone,
  Terminal,
  Workflow
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { WorkflowExecutionState } from '../shared/types/automation';
import { NAV_SECTIONS } from '../shared/constants/navigation';
import type { NavSectionId } from '../shared/types/device';
import { Phase2Placeholder } from './components/Phase2Placeholder';
import { StatusPill } from './components/StatusPill';
import { AppManagerPage } from './features/app-manager/AppManagerPage';
import { AutomationStudioPage } from './features/automation/AutomationStudioPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { DeviceManagerPage } from './features/device-manager/DeviceManagerPage';
import { DeviceWorkspacePage } from './features/device-workspace/DeviceWorkspacePage';
import { FileExplorerPage } from './features/file-explorer/FileExplorerPage';
import { IphoneCarPlayPage } from './features/iphone/IphoneCarPlayPage';
import { DiagnosticsPage } from './features/logcat/DiagnosticsPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { useAutolab } from './hooks/useAutolab';
import { getAutolabApi, hasAutolabBridge } from './services/autolabClient';

const SECTION_ICONS: Record<NavSectionId, typeof LayoutDashboard> = {
  dashboard: LayoutDashboard,
  workspace: Columns2,
  devices: Smartphone,
  iphone: CarFront,
  files: FolderOpen,
  apps: Package,
  logs: Terminal,
  automation: Workflow,
  reports: FileBarChart2,
  settings: Settings
};

export function App() {
  const [activeSection, setActiveSection] = useState<NavSectionId>('dashboard');
  const [activeExecution, setActiveExecution] = useState<WorkflowExecutionState | null>(null);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();
    void api.getActiveExecution().then((st) => setActiveExecution(st));
    return api.onExecutionUpdated((st) => setActiveExecution(st));
  }, []);
  const {
    devices,
    capabilities,
    events,
    logs,
    androidDevice,
    iosDevice,
    selectedAndroidId,
    setSelectedAndroidId,
    setSelectedIosId,
    error,
    refreshAll,
    clearLogs
  } = useAutolab();

  return (
    <div className="grid h-screen grid-rows-[46px_1fr] overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="drag-region flex items-center justify-between border-b border-slate-800 bg-slate-900/95 px-4 pl-20">
        <div className="flex items-center gap-2.5">
          <div className="grid h-7 w-7 place-items-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white shadow">
            <CarFront className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight">AutoLab Workbench</span>
          <span className="hidden text-xs text-slate-400 sm:inline">
            Automotive Dual-Device Lab (Phase 5 Automation)
          </span>
        </div>

        <div className="no-drag flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px]">
            <Cpu className="h-3.5 w-3.5 text-blue-400" />
            <span className="text-slate-300">HU:</span>
            <StatusPill
              state={androidDevice?.connectionState ?? 'offline'}
              label={androidDevice ? androidDevice.name : selectedAndroidId ? 'Disconnected' : 'None'}
            />
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-slate-800 bg-slate-950 px-2.5 py-1 text-[11px]">
            <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
            <span className="text-slate-300">iPhone:</span>
            <StatusPill
              state={iosDevice?.connectionState ?? 'offline'}
              label={iosDevice ? iosDevice.name : 'None'}
            />
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="grid min-h-0 grid-cols-[224px_1fr]">
        {/* Left Navigation */}
        <aside className="flex flex-col justify-between overflow-y-auto border-r border-slate-800 bg-slate-900/70 p-2.5">
          <nav className="space-y-1">
            {NAV_SECTIONS.map((item) => {
              const Icon = SECTION_ICONS[item.id];
              const isActive = activeSection === item.id;
              const isFuture = item.id === 'automation' || item.id === 'reports';
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveSection(item.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                    isActive
                      ? 'border border-blue-500/40 bg-blue-500/15 text-blue-300'
                      : 'border border-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </span>
                  {isFuture && (
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-400">
                      {item.id === 'automation' ? 'P5' : 'P6'}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="mt-4 space-y-1.5 border-t border-slate-800 pt-3 text-[11px] text-slate-400">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Adapter Readiness
            </div>
            <div className="flex justify-between">
              <span>ADB</span>
              <span className="font-mono text-slate-200">{capabilities?.adb.available ? 'OK' : 'Missing'}</span>
            </div>
            <div className="flex justify-between">
              <span>scrcpy</span>
              <span className="font-mono text-slate-200">{capabilities?.scrcpy.available ? 'OK' : 'Missing'}</span>
            </div>
            <div className="flex justify-between">
              <span>libimobiledevice</span>
              <span className="font-mono text-slate-200">
                {capabilities?.ios.ideviceIdAvailable ? 'OK' : 'Missing'}
              </span>
            </div>
          </div>
        </aside>

        {/* Active Page */}
        <main className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-slate-950">
          {error && (
            <div className="border-b border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
              {error}
            </div>
          )}

          {activeExecution?.activeManualIntervention && activeSection !== 'automation' && (
            <div className="flex items-center justify-between gap-3 border-b border-amber-500/50 bg-amber-500/15 px-4 py-2 text-xs text-amber-100">
              <span>
                <strong>Automation Manual Gate ({activeExecution.workflowName}):</strong>{' '}
                {activeExecution.activeManualIntervention.instruction}
              </span>
              <div className="flex shrink-0 gap-2">
                <button
                  onClick={() => void getAutolabApi().resolveManualIntervention(true)}
                  className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                >
                  Confirm &amp; Resume
                </button>
                <button
                  onClick={() => setActiveSection('automation')}
                  className="rounded border border-amber-400/50 bg-slate-900 px-2.5 py-1 text-amber-200"
                >
                  Open Monitor
                </button>
              </div>
            </div>
          )}

          {activeSection === 'dashboard' && (
            <DashboardPage
              devices={devices}
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              capabilities={capabilities}
              events={events}
              onRefresh={() => void refreshAll()}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'workspace' && (
            <DeviceWorkspacePage
              devices={devices}
              selectedAndroidId={selectedAndroidId}
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              capabilities={capabilities}
              onSelectAndroid={(id) => setSelectedAndroidId(id || null)}
              onSelectIos={(id) => setSelectedIosId(id || null)}
              onRefresh={() => void refreshAll()}
              onNavigate={setActiveSection}
            />
          )}

          {activeSection === 'devices' && (
            <DeviceManagerPage
              devices={devices}
              onRefresh={() => void refreshAll()}
              onSelectAndroid={(id) => setSelectedAndroidId(id)}
              onOpenWorkspace={() => setActiveSection('workspace')}
            />
          )}

          {activeSection === 'iphone' && (
            <IphoneCarPlayPage
              devices={devices}
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              capabilities={capabilities}
              onSelectIos={(id) => setSelectedIosId(id || null)}
              onRefresh={() => void refreshAll()}
              onOpenWorkspace={() => setActiveSection('workspace')}
            />
          )}

          {activeSection === 'files' && <FileExplorerPage androidDevice={androidDevice} />}

          {activeSection === 'apps' && <AppManagerPage androidDevice={androidDevice} />}

          {activeSection === 'logs' && (
            <DiagnosticsPage
              androidDevice={androidDevice}
              systemLogs={logs}
              onClearSystemLogs={() => void clearLogs()}
            />
          )}

          {activeSection === 'automation' && (
            <AutomationStudioPage
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              activeExecution={activeExecution}
              onExecutionStateChange={setActiveExecution}
              onOpenWorkspace={() => setActiveSection('workspace')}
            />
          )}

          {activeSection === 'reports' && (
            <Phase2Placeholder
              title="Test Reports"
              phaseLabel="Scheduled for Phase 6"
              description="SQLite-backed execution history with step-by-step screenshots, correlated logs, and HTML/JSON export."
              plannedItems={[
                'SQLite persistence for test runs and step artifacts',
                'Correlated Android & iPhone timestamps',
                'Self-contained HTML & JSON report export'
              ]}
            />
          )}

          {activeSection === 'settings' && (
            <SettingsPage capabilities={capabilities} onRefresh={() => void refreshAll()} />
          )}
        </main>
      </div>
    </div>
  );
}
