import { Bug, FolderOpen, Info, Layers, Package, Smartphone } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from './api';
import { AppManager } from './components/AppManager';
import { DebugWorkspace } from './components/DebugWorkspace';
import { DeviceInfoAndShell } from './components/DeviceInfoAndShell';
import { DeviceSidebar } from './components/DeviceSidebar';
import { FileExplorer } from './components/FileExplorer';
import { ScreenMirror } from './components/ScreenMirror';
import type { Capabilities, Device, UiNode } from './types';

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

export function App() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [activeTab, setActiveTab] = useState<'files' | 'debug' | 'apps' | 'info'>('files');
  const [uiTree, setUiTree] = useState<UiNode | null>(null);
  const [selectedUiNode, setSelectedUiNode] = useState<UiNode | null>(null);
  const [showUiOverlay, setShowUiOverlay] = useState(false);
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
    setLoadingDevices(true);
    try {
      const [caps, devRes] = await Promise.all([api.getCapabilities(), api.getDevices()]);
      setCapabilities(caps);
      setDevices(devRes.devices);
      setSelectedId((prev) => {
        if (prev && devRes.devices.some((d) => d.id === prev)) return prev;
        const firstOnline = devRes.devices.find((d) => d.status === 'online');
        return firstOnline?.id || devRes.devices[0]?.id || null;
      });
    } catch (err) {
      notify((err as Error).message, true);
    } finally {
      setLoadingDevices(false);
    }
  }, [notify]);

  useEffect(() => {
    refreshAll();
    const interval = setInterval(refreshAll, 6000);
    return () => clearInterval(interval);
  }, [refreshAll]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.id === selectedId) || null,
    [devices, selectedId]
  );

  useEffect(() => {
    setUiTree(null);
    setSelectedUiNode(null);
    setShowUiOverlay(false);
  }, [selectedId]);

  const flatUiNodes = useMemo(() => flattenNodes(uiTree), [uiTree]);

  const handleCaptureUi = async () => {
    if (!selectedDevice || selectedDevice.platform !== 'android') return;
    try {
      const res = await api.inspectUi(selectedDevice.id);
      setUiTree(res.tree);
      setShowUiOverlay(true);
      notify('Captured UI hierarchy');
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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">
            <Layers size={17} />
          </div>
          <span>DeviceDeck</span>
          <span style={{ fontWeight: 400, fontSize: 12, color: 'var(--text-secondary)' }}>
            Visual Device & Emulator Cockpit
          </span>
        </div>

        <div className="topbar-meta">
          {selectedDevice && (
            <span className="status-pill online" style={{ background: 'var(--bg-card)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}>
              <Smartphone size={12} />
              {selectedDevice.name} · {selectedDevice.platform.toUpperCase()}
            </span>
          )}
        </div>
      </header>

      <div className="main-grid">
        <DeviceSidebar
          devices={devices}
          selectedId={selectedId}
          capabilities={capabilities}
          loading={loadingDevices}
          onSelect={(d) => setSelectedId(d.id)}
          onRefresh={refreshAll}
          onStart={async (d) => {
            try {
              await api.startDevice(d.id);
              notify(`Starting ${d.name}...`);
              setTimeout(refreshAll, 2500);
            } catch (err) {
              notify((err as Error).message, true);
            }
          }}
          onStop={async (d) => {
            try {
              await api.stopDevice(d.id);
              notify(`Stopped ${d.name}`);
              setTimeout(refreshAll, 1500);
            } catch (err) {
              notify((err as Error).message, true);
            }
          }}
          onConnectWireless={async (hostPort) => {
            try {
              const res = await api.connectWireless(hostPort);
              notify(res.output || `Connected to ${hostPort}`);
              await refreshAll();
            } catch (err) {
              notify((err as Error).message, true);
            }
          }}
          onPairWireless={async (hostPort, code) => {
            try {
              const res = await api.pairWireless(hostPort, code);
              notify(res.output || `Paired with ${hostPort}`);
              await refreshAll();
            } catch (err) {
              notify((err as Error).message, true);
            }
          }}
        />

        <ScreenMirror
          device={selectedDevice}
          uiNodes={flatUiNodes}
          selectedUiNodeId={selectedUiNode?.id || null}
          showUiOverlay={showUiOverlay}
          onToggleUiOverlay={handleToggleUiOverlay}
          onSelectUiNode={(node) => {
            setSelectedUiNode(node);
            setActiveTab('debug');
          }}
          onNotify={notify}
        />

        <main className="workspace-pane">
          <div className="tab-bar">
            <button className={`tab-btn ${activeTab === 'files' ? 'active' : ''}`} onClick={() => setActiveTab('files')}>
              <FolderOpen size={14} />
              Files (Push / Pull)
            </button>
            <button className={`tab-btn ${activeTab === 'debug' ? 'active' : ''}`} onClick={() => setActiveTab('debug')}>
              <Bug size={14} />
              Debugger & Logs
            </button>
            <button className={`tab-btn ${activeTab === 'apps' ? 'active' : ''}`} onClick={() => setActiveTab('apps')}>
              <Package size={14} />
              Apps & Install
            </button>
            <button className={`tab-btn ${activeTab === 'info' ? 'active' : ''}`} onClick={() => setActiveTab('info')}>
              <Info size={14} />
              Device & Shell
            </button>
          </div>

          {!selectedDevice ? (
            <div className="empty-state">
              <Layers size={38} color="var(--text-muted)" />
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Select a device to inspect</div>
              <div>Browse files, stream live logs, install apps, and control the screen visually without CLI commands.</div>
            </div>
          ) : selectedDevice.status !== 'online' && activeTab !== 'info' ? (
            <div className="empty-state">
              <Smartphone size={36} color="var(--text-muted)" />
              <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>Device is {selectedDevice.status}</div>
              <div>Bring {selectedDevice.name} online to browse files, inspect logs, and manage apps.</div>
            </div>
          ) : (
            <>
              {activeTab === 'files' && <FileExplorer device={selectedDevice} onNotify={notify} />}
              {activeTab === 'debug' && (
                <DebugWorkspace
                  device={selectedDevice}
                  uiTree={uiTree}
                  selectedUiNode={selectedUiNode}
                  onCaptureUi={handleCaptureUi}
                  onSelectUiNode={(node) => setSelectedUiNode(node)}
                  onNotify={notify}
                />
              )}
              {activeTab === 'apps' && <AppManager device={selectedDevice} onNotify={notify} />}
              {activeTab === 'info' && <DeviceInfoAndShell device={selectedDevice} onNotify={notify} />}
            </>
          )}
        </main>
      </div>

      {toast && <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.msg}</div>}
    </div>
  );
}
