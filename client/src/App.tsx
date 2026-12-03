import {
  Activity,
  CarFront,
  Columns2,
  Cpu,
  FolderOpen,
  History,
  LayoutDashboard,
  Package,
  Settings,
  Smartphone,
  Terminal,
  Workflow as WorkflowIcon
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { AppManager } from './components/AppManager';
import { AutomationStudio } from './components/AutomationStudio';
import { DashboardView } from './components/DashboardView';
import { DeviceManagerView } from './components/DeviceManagerView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { DualWorkspace } from './components/DualWorkspace';
import { FileExplorer } from './components/FileExplorer';
import { SettingsView } from './components/SettingsView';
import { TestHistoryView } from './components/TestHistoryView';
import type { Capabilities, Device, NavSection, TestRun, UiNode } from './types';

function flattenNodes(root: UiNode | null): UiNode[] {
  if (!root) return [];
  const list: UiNode[] = [];
  const walk = (node: UiNode) => {
    if (node.bounds && node.bounds.width > 0 && node.bounds.height > 0) {
      list.push(node);
    }
    node.children.forEach(walk);
  };
  walk(root);
  return list;
}

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'workspace', label: 'Device Workspace', icon: Columns2 },
  { id: 'devices', label: 'Device Manager', icon: Smartphone },
  { id: 'files', label: 'File Explorer', icon: FolderOpen },
  { id: 'apps', label: 'Application Manager', icon: Package },
  { id: 'logs', label: 'Logcat & Diagnostics', icon: Terminal },
  { id: 'automation', label: 'Automation Studio', icon: WorkflowIcon },
  { id: 'history', label: 'Test History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings }
];

export function App() {
  const [nav, setNav] = useState<NavSection>('workspace');
  const [devices, setDevices] = useState<Device[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [androidId, setAndroidId] = useState<string | null>(null);
  const [iosId, setIosId] = useState<string | null>(null);
  const [utilityTarget, setUtilityTarget] = useState<'android' | 'ios'>('android');

  const [uiTree, setUiTree] = useState<UiNode | null>(null);
  const [selectedUiNode, setSelectedUiNode] = useState<UiNode | null>(null);
  const [showUiOverlay, setShowUiOverlay] = useState(false);

  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [selectedHistoryRunId, setSelectedHistoryRunId] = useState<string | null>(null);
  const [manualGate, setManualGate] = useState<{ runId: string; stepId: string; instructions: string } | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  const notify = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshAll = useCallback(async () => {
    try {
      const [caps, devRes, runsRes] = await Promise.all([api.getCapabilities(), api.getDevices(), api.getRuns(30)]);
      setCapabilities(caps);
      setDevices(devRes.devices);
      setRuns(runsRes.runs);

      const androids = devRes.devices.filter((d) => d.platform === 'android');
      const ioss = devRes.devices.filter((d) => d.platform === 'ios');

      setAndroidId((prev) => {
        if (prev && androids.some((d) => d.id === prev)) return prev;
        return androids.find((d) => d.status === 'online')?.id || androids[0]?.id || null;
      });

      setIosId((prev) => {
        if (prev && ioss.some((d) => d.id === prev)) return prev;
        return ioss.find((d) => d.status === 'online')?.id || ioss[0]?.id || null;
      });
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  useEffect(() => {
    refreshAll();
    const interval = setInterval(refreshAll, 6000);

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/events`);
    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'devices' && Array.isArray(msg.devices)) {
          setDevices(msg.devices);
        } else if (msg.type === 'automation') {
          if (msg.type === 'automation' && msg.stepId && msg.instructions) {
            setManualGate({ runId: msg.runId, stepId: msg.stepId, instructions: msg.instructions });
          } else if (msg.status && ['passed', 'failed', 'aborted'].includes(msg.status)) {
            setManualGate(null);
            api.getRuns(30).then((r) => setRuns(r.runs)).catch(() => {});
            notify(`Workflow finished: ${msg.status.toUpperCase()}`, msg.status !== 'passed');
          }
        }
      } catch {
        // ignore
      }
    };

    return () => {
      clearInterval(interval);
      ws.close();
    };
  }, [refreshAll, notify]);

  const androidDevice = useMemo(() => devices.find((d) => d.id === androidId) || null, [devices, androidId]);
  const iosDevice = useMemo(() => devices.find((d) => d.id === iosId) || null, [devices, iosId]);
  const utilityDevice = utilityTarget === 'android' ? androidDevice : iosDevice;

  useEffect(() => {
    setUiTree(null);
    setSelectedUiNode(null);
    setShowUiOverlay(false);
  }, [androidId]);

  const flatUiNodes = useMemo(() => flattenNodes(uiTree), [uiTree]);

  const handleCaptureUi = async () => {
    if (!androidDevice || androidDevice.status !== 'online') return;
    try {
      const res = await api.inspectUi(androidDevice.id);
      setUiTree(res.tree);
      setShowUiOverlay(true);
      notify('Captured Android HU UI hierarchy');
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  const handleToggleUiOverlay = async () => {
    if (!showUiOverlay && !uiTree) {
      await handleCaptureUi();
      return;
    }
    setShowUiOverlay((v) => !v);
  };

  const launchBtWorkflow = async () => {
    setNav('automation');
    try {
      const res = await api.startRun({
        workflowId: 'builtin-bt-pairing',
        androidId: androidDevice?.id || null,
        iosId: iosDevice?.id || null
      });
      setActiveRunId(res.runId);
      notify(`Started HU <-> iPhone Bluetooth Pairing (${res.runId})`);
    } catch (err) {
      notify((err as Error).message, true);
    }
  };

  return (
    <div className="workbench-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">
            <CarFront size={16} />
          </div>
          <span>AutoLab Workbench</span>
          <span style={{ fontWeight: 400, fontSize: 11.5, color: 'var(--text-secondary)' }}>
            Android Automotive / IVI &amp; Apple CarPlay Lab
          </span>
        </div>

        <div className="topbar-meta">
          {capabilities?.simulatedMode && <span className="status-pill simulated">SIMULATED MODE ACTIVE</span>}
          <span className={`status-pill ${androidDevice?.status || 'offline'}`}>
            <Cpu size={11} />
            HU: {androidDevice ? androidDevice.name : 'Disconnected'}
          </span>
          <span className={`status-pill ${iosDevice?.status || 'offline'}`}>
            <Smartphone size={11} />
            iPhone: {iosDevice ? iosDevice.name : 'Disconnected'}
          </span>
          {activeRunId && manualGate && (
            <button className="btn btn-sm btn-primary" onClick={() => setNav('automation')}>
              <Activity size={12} /> Manual Gate Pending
            </button>
          )}
        </div>
      </header>

      <div className="workbench-body">
        <aside className="nav-rail">
          <div className="nav-list">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  className={`nav-item ${nav === item.id ? 'active' : ''}`}
                  onClick={() => setNav(item.id)}
                >
                  <Icon size={15} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="cap-grid">
            <div style={{ fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', fontSize: 10 }}>
              Bench Adapters
            </div>
            <div className="cap-row">
              <span>ADB</span>
              <span className="mono">{capabilities?.android.adb ? 'Ready' : 'Missing'}</span>
            </div>
            <div className="cap-row">
              <span>scrcpy</span>
              <span className="mono">{capabilities?.android.scrcpy ? 'Ready' : 'Fallback'}</span>
            </div>
            <div className="cap-row">
              <span>libimobiledevice</span>
              <span className="mono">{capabilities?.ios.libimobiledevice ? 'Ready' : 'Missing'}</span>
            </div>
            <div className="cap-row">
              <span>WDA (XCTest)</span>
              <span className="mono">{capabilities?.ios.wdaReachable ? 'Connected' : 'Off'}</span>
            </div>
          </div>
        </aside>

        <main className="content-stage">
          {nav === 'dashboard' && (
            <DashboardView
              devices={devices}
              capabilities={capabilities}
              runs={runs}
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              onNavigate={setNav}
              onRefresh={refreshAll}
              onQuickStartBtWorkflow={launchBtWorkflow}
            />
          )}

          {nav === 'workspace' && (
            <DualWorkspace
              devices={devices}
              capabilities={capabilities}
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              onSelectAndroid={(id) => setAndroidId(id || null)}
              onSelectIos={(id) => setIosId(id || null)}
              uiNodes={flatUiNodes}
              selectedUiNodeId={selectedUiNode?.id || null}
              showUiOverlay={showUiOverlay}
              onToggleUiOverlay={handleToggleUiOverlay}
              onSelectUiNode={(node) => {
                setSelectedUiNode(node);
                setNav('logs');
              }}
              onRefresh={refreshAll}
              onRunBtWorkflow={launchBtWorkflow}
              onNotify={notify}
            />
          )}

          {nav === 'devices' && (
            <DeviceManagerView
              devices={devices}
              capabilities={capabilities}
              androidId={androidId}
              iosId={iosId}
              onSelectAndroid={(id) => setAndroidId(id)}
              onSelectIos={(id) => setIosId(id)}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}

          {(nav === 'files' || nav === 'apps') && (
            <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
              <div className="sync-bar">
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <strong>Target Device:</strong>
                  <button
                    className={`btn btn-sm ${utilityTarget === 'android' ? 'btn-primary' : ''}`}
                    onClick={() => setUtilityTarget('android')}
                  >
                    Android HU ({androidDevice?.name || 'None'})
                  </button>
                  <button
                    className={`btn btn-sm ${utilityTarget === 'ios' ? 'btn-primary' : ''}`}
                    onClick={() => setUtilityTarget('ios')}
                  >
                    iPhone ({iosDevice?.name || 'None'})
                  </button>
                </div>
              </div>
              {!utilityDevice || utilityDevice.status !== 'online' ? (
                <div className="empty-state">
                  <Smartphone size={36} color="var(--text-muted)" />
                  <div>Assign and connect an online {utilityTarget === 'android' ? 'Android Head Unit' : 'iPhone'} to use this tool.</div>
                </div>
              ) : nav === 'files' ? (
                <FileExplorer device={utilityDevice} onNotify={notify} />
              ) : (
                <AppManager device={utilityDevice} onNotify={notify} />
              )}
            </div>
          )}

          {nav === 'logs' && (
            <DiagnosticsView
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              uiTree={uiTree}
              selectedUiNode={selectedUiNode}
              onCaptureUi={handleCaptureUi}
              onSelectUiNode={(node) => setSelectedUiNode(node)}
              onNotify={notify}
            />
          )}

          {nav === 'automation' && (
            <AutomationStudio
              androidDevice={androidDevice}
              iosDevice={iosDevice}
              activeRunId={activeRunId}
              manualGate={manualGate}
              onRunStarted={(id) => setActiveRunId(id)}
              onGateResolved={() => setManualGate(null)}
              onOpenReport={(runId) => {
                setSelectedHistoryRunId(runId);
                setNav('history');
              }}
              onNotify={notify}
            />
          )}

          {nav === 'history' && (
            <TestHistoryView
              selectedRunId={selectedHistoryRunId}
              onSelectRunId={setSelectedHistoryRunId}
              onNotify={notify}
            />
          )}

          {nav === 'settings' && (
            <SettingsView
              capabilities={capabilities}
              onSettingsUpdated={refreshAll}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {toast && <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  );
}
