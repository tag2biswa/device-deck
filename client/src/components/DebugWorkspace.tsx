import { Download, Layers, Pause, Play, RefreshCw, Sliders, Terminal, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Device, LogEntry, UiNode } from '../types';

interface Props {
  device: Device;
  uiTree: UiNode | null;
  selectedUiNode: UiNode | null;
  onCaptureUi: () => Promise<void>;
  onSelectUiNode: (node: UiNode) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LEVELS = ['ALL', 'V', 'D', 'I', 'W', 'E', 'F'];

export function DebugWorkspace({
  device,
  uiTree,
  selectedUiNode,
  onCaptureUi,
  onSelectUiNode,
  onNotify
}: Props) {
  const [subTab, setSubTab] = useState<'logs' | 'ui' | 'toggles'>('logs');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [batterySlider, setBatterySlider] = useState(85);
  const [capturingUi, setCapturingUi] = useState(false);
  const [toggles, setToggles] = useState({
    layoutBounds: false,
    gpuOverdraw: false,
    pointerLocation: false,
    darkMode: false,
    stayAwake: false
  });

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLogs([]);
    if (device.status !== 'online') return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/logs?id=${encodeURIComponent(device.id)}`);

    ws.onmessage = (event) => {
      if (pausedRef.current) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'log' && msg.entry) {
          setLogs((prev) => {
            const next = [...prev, msg.entry];
            return next.length > 1500 ? next.slice(-1500) : next;
          });
        } else if (msg.type === 'error' && msg.error) {
          setLogs((prev) => [
            ...prev.slice(-1499),
            { timestamp: '', pid: '', tid: '', level: 'E', tag: 'stream', message: msg.error, raw: msg.error }
          ]);
        }
      } catch {
        // ignore
      }
    };

    return () => ws.close();
  }, [device.id, device.status]);

  useEffect(() => {
    if (autoScroll && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (!q) return true;
      return (
        entry.tag.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        entry.pid.includes(q)
      );
    });
  }, [logs, levelFilter, search]);

  const handleToggle = async (key: keyof typeof toggles) => {
    const nextVal = !toggles[key];
    try {
      await api.applyDebugToggle(device.id, key, nextVal);
      setToggles((prev) => ({ ...prev, [key]: nextVal }));
      onNotify(`${key} set to ${nextVal ? 'ON' : 'OFF'}`);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const handleClearLogs = async () => {
    setLogs([]);
    if (device.platform === 'android') {
      try {
        await api.applyDebugToggle(device.id, 'clearLogcat', true);
      } catch {
        // ignore
      }
    }
  };

  const handleExportLogs = () => {
    const text = filteredLogs.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${device.name.replace(/\s+/g, '_')}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderTreeNode = (node: UiNode, depth = 0) => {
    const shortClass = node.className.split('.').pop() || node.className;
    const label = node.text || node.contentDesc || node.resourceId.split('/').pop() || '';
    const isSelected = selectedUiNode?.id === node.id;

    return (
      <div key={node.id}>
        <div
          onClick={() => onSelectUiNode(node)}
          style={{
            padding: '3px 6px',
            paddingLeft: `${8 + depth * 14}px`,
            cursor: 'pointer',
            borderRadius: 5,
            background: isSelected ? 'var(--accent-soft)' : 'transparent',
            color: isSelected ? '#93c5fd' : 'var(--text-primary)',
            display: 'flex',
            gap: 6,
            alignItems: 'center'
          }}
        >
          <span className="mono" style={{ color: '#38bdf8' }}>
            {shortClass}
          </span>
          {label && (
            <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              "{label}"
            </span>
          )}
          {node.clickable && (
            <span style={{ fontSize: 10, padding: '0 4px', borderRadius: 4, background: 'var(--green-soft)', color: 'var(--green)' }}>
              clickable
            </span>
          )}
        </div>
        {node.children.map((child) => renderTreeNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="tab-body">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <button className={`btn btn-sm ${subTab === 'logs' ? 'btn-primary' : ''}`} onClick={() => setSubTab('logs')}>
          <Terminal size={12} />
          Live Logs ({filteredLogs.length})
        </button>
        {device.platform === 'android' && (
          <button className={`btn btn-sm ${subTab === 'ui' ? 'btn-primary' : ''}`} onClick={() => setSubTab('ui')}>
            <Layers size={12} />
            UI Hierarchy Inspector
          </button>
        )}
        <button className={`btn btn-sm ${subTab === 'toggles' ? 'btn-primary' : ''}`} onClick={() => setSubTab('toggles')}>
          <Sliders size={12} />
          Visual Debug Controls
        </button>
      </div>

      {subTab === 'logs' && (
        <>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="input"
              style={{ flex: 1, minWidth: 160 }}
              placeholder="Search tag, PID, or message..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 3 }}>
              {LEVELS.map((lvl) => (
                <button
                  key={lvl}
                  className={`btn btn-sm ${levelFilter === lvl ? 'btn-primary' : ''}`}
                  onClick={() => setLevelFilter(lvl)}
                >
                  {lvl}
                </button>
              ))}
            </div>
            <button className="btn btn-sm" onClick={() => setPaused((p) => !p)}>
              {paused ? <Play size={12} /> : <Pause size={12} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button className="btn btn-sm" onClick={() => setAutoScroll((a) => !a)}>
              {autoScroll ? 'Auto-scroll: ON' : 'Auto-scroll: OFF'}
            </button>
            <button className="btn btn-sm" onClick={handleClearLogs} title="Clear logs">
              <Trash2 size={12} />
            </button>
            <button className="btn btn-sm" onClick={handleExportLogs} title="Export .txt">
              <Download size={12} />
            </button>
          </div>

          <div ref={logBoxRef} className="log-stream">
            {filteredLogs.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', padding: 16 }}>Waiting for log events...</div>
            ) : (
              filteredLogs.map((l, idx) => (
                <div key={idx} className={`log-row lvl-${l.level}`}>
                  <span style={{ color: 'var(--text-muted)' }}>{l.timestamp || '—'}</span>
                  <span style={{ fontWeight: 700 }}>{l.level}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.tag}</span>
                  <span>{l.message}</span>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {subTab === 'ui' && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 270px', gap: 10, flex: 1, minHeight: 0 }}>
          <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 600 }}>View Hierarchy</span>
              <button
                className="btn btn-sm btn-primary"
                disabled={capturingUi}
                onClick={async () => {
                  setCapturingUi(true);
                  try {
                    await onCaptureUi();
                  } finally {
                    setCapturingUi(false);
                  }
                }}
              >
                <RefreshCw size={12} />
                {capturingUi ? 'Dumping UI...' : 'Capture UI Tree'}
              </button>
            </div>
            <div style={{ flex: 1, overflow: 'auto' }}>
              {uiTree ? (
                renderTreeNode(uiTree)
              ) : (
                <div style={{ color: 'var(--text-muted)', padding: 12 }}>
                  Click "Capture UI Tree" or toggle "Inspect UI" above the screen mirror to inspect elements visually.
                </div>
              )}
            </div>
          </div>

          <div className="panel-card" style={{ overflow: 'auto' }}>
            <div style={{ fontWeight: 600, marginBottom: 8 }}>Selected Node</div>
            {selectedUiNode ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}>
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Class</div>
                  <div className="mono">{selectedUiNode.className}</div>
                </div>
                {selectedUiNode.resourceId && (
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Resource ID</div>
                    <div className="mono">{selectedUiNode.resourceId}</div>
                  </div>
                )}
                {selectedUiNode.text && (
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Text</div>
                    <div>{selectedUiNode.text}</div>
                  </div>
                )}
                {selectedUiNode.contentDesc && (
                  <div>
                    <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Content Desc</div>
                    <div>{selectedUiNode.contentDesc}</div>
                  </div>
                )}
                <div>
                  <div style={{ color: 'var(--text-muted)', fontSize: 11 }}>Bounds</div>
                  <div className="mono">{selectedUiNode.boundsRaw}</div>
                </div>
                {selectedUiNode.bounds && (
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={async () => {
                      await api.sendInput(device.id, {
                        type: 'tap',
                        x: selectedUiNode.bounds!.centerX,
                        y: selectedUiNode.bounds!.centerY
                      });
                      onNotify(`Tapped (${selectedUiNode.bounds!.centerX}, ${selectedUiNode.bounds!.centerY})`);
                    }}
                  >
                    Tap Element Center
                  </button>
                )}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)' }}>Click any element in the tree or screen overlay.</div>
            )}
          </div>
        </div>
      )}

      {subTab === 'toggles' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontWeight: 600 }}>Dark Mode</div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Toggle system night appearance</div>
            </div>
            <button
              className={`btn btn-sm ${toggles.darkMode ? 'btn-primary' : ''}`}
              onClick={() => handleToggle('darkMode')}
            >
              {toggles.darkMode ? 'Dark' : 'Light'}
            </button>
          </div>

          {device.platform === 'android' && (
            <>
              <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Show Layout Bounds</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Draw margins & view borders on device</div>
                </div>
                <button
                  className={`btn btn-sm ${toggles.layoutBounds ? 'btn-primary' : ''}`}
                  onClick={() => handleToggle('layoutBounds')}
                >
                  {toggles.layoutBounds ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>GPU Overdraw</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Visualize pixel overdraw heatmaps</div>
                </div>
                <button
                  className={`btn btn-sm ${toggles.gpuOverdraw ? 'btn-primary' : ''}`}
                  onClick={() => handleToggle('gpuOverdraw')}
                >
                  {toggles.gpuOverdraw ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Pointer Location</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Show touch trail & XY coordinates</div>
                </div>
                <button
                  className={`btn btn-sm ${toggles.pointerLocation ? 'btn-primary' : ''}`}
                  onClick={() => handleToggle('pointerLocation')}
                >
                  {toggles.pointerLocation ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>Stay Awake (USB)</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Keep screen on while connected</div>
                </div>
                <button
                  className={`btn btn-sm ${toggles.stayAwake ? 'btn-primary' : ''}`}
                  onClick={() => handleToggle('stayAwake')}
                >
                  {toggles.stayAwake ? 'ON' : 'OFF'}
                </button>
              </div>

              <div className="panel-card" style={{ gridColumn: '1 / -1', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>Simulate Battery Level ({batterySlider}%)</div>
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>Test low-battery behavior visually</div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn btn-sm btn-primary"
                      onClick={async () => {
                        await api.applyDebugToggle(device.id, 'batteryLevel', batterySlider);
                        onNotify(`Simulated battery set to ${batterySlider}%`);
                      }}
                    >
                      Apply
                    </button>
                    <button
                      className="btn btn-sm"
                      onClick={async () => {
                        await api.applyDebugToggle(device.id, 'batteryReset', true);
                        onNotify('Battery simulation reset');
                      }}
                    >
                      Reset
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={batterySlider}
                  onChange={(e) => setBatterySlider(Number(e.target.value))}
                />
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
