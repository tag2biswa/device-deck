import { Download, Layers, Pause, Play, Plus, RefreshCw, Save, Sliders, Terminal, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import type { Device, DiagnosticEvent, LogEntry, LogFilter, UiNode } from '../types';

interface Props {
  androidDevice: Device | null;
  iosDevice: Device | null;
  uiTree: UiNode | null;
  selectedUiNode: UiNode | null;
  onCaptureUi: () => Promise<void>;
  onSelectUiNode: (node: UiNode) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const LEVELS = ['ALL', 'V', 'D', 'I', 'W', 'E', 'F'];

export function DiagnosticsView({
  androidDevice,
  iosDevice,
  uiTree,
  selectedUiNode,
  onCaptureUi,
  onSelectUiNode,
  onNotify
}: Props) {
  const [subTab, setSubTab] = useState<'stream' | 'unified' | 'ui' | 'toggles' | 'shell'>('stream');
  const [targetSource, setTargetSource] = useState<'android' | 'ios'>('android');
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [events, setEvents] = useState<DiagnosticEvent[]>([]);
  const [filters, setFilters] = useState<LogFilter[]>([]);
  const [activeFilterId, setActiveFilterId] = useState<string>('');
  const [paused, setPaused] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const [levelFilter, setLevelFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [useRegex, setUseRegex] = useState(false);
  const [pidFilter, setPidFilter] = useState('');
  const [tagFilter, setTagFilter] = useState('');
  const [timestampQuery, setTimestampQuery] = useState('');
  const [batterySlider, setBatterySlider] = useState(85);
  const [capturingUi, setCapturingUi] = useState(false);
  const [shellCmd, setShellCmd] = useState('dumpsys bluetooth_manager | head -n 40');
  const [shellOut, setShellOut] = useState('');
  const [toggles, setToggles] = useState({
    layoutBounds: false,
    gpuOverdraw: false,
    pointerLocation: false,
    darkMode: false,
    stayAwake: false
  });

  const activeDevice = targetSource === 'android' ? androidDevice : iosDevice;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const loadFiltersAndEvents = async () => {
    try {
      const [fRes, eRes] = await Promise.all([api.getLogFilters(), api.getDiagnosticEvents(250)]);
      setFilters(fRes.filters);
      setEvents(eRes.events);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadFiltersAndEvents();
  }, []);

  useEffect(() => {
    setLogs([]);
    if (!activeDevice || activeDevice.status !== 'online') return;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/logs?id=${encodeURIComponent(activeDevice.id)}`);

    ws.onmessage = (event) => {
      if (pausedRef.current) return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'log' && msg.entry) {
          setLogs((prev) => {
            const next = [...prev, msg.entry];
            return next.length > 2000 ? next.slice(-2000) : next;
          });
        } else if (msg.type === 'error' && msg.error) {
          setLogs((prev) => [
            ...prev.slice(-1999),
            { timestamp: new Date().toISOString().slice(11, 23), pid: '', tid: '', level: 'E', tag: 'stream', message: msg.error, raw: msg.error }
          ]);
        }
      } catch {
        // ignore
      }
    };

    return () => ws.close();
  }, [activeDevice?.id, activeDevice?.status]);

  useEffect(() => {
    if (autoScroll && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const applyPreset = (f: LogFilter) => {
    if (activeFilterId === f.id) {
      setActiveFilterId('');
      setSearch('');
      setUseRegex(false);
      return;
    }
    setActiveFilterId(f.id);
    setSearch(f.query);
    setUseRegex(f.regex);
  };

  const handleSaveCustomFilter = async () => {
    const name = window.prompt('Save current filter as preset name:');
    if (!name?.trim()) return;
    try {
      const res = await api.saveLogFilter({
        name: name.trim(),
        platform: targetSource,
        query: search,
        regex: useRegex,
        levels: levelFilter === 'ALL' ? LEVELS.slice(1) : [levelFilter],
        tags: tagFilter ? [tagFilter] : []
      });
      setFilters((prev) => [...prev, res.filter]);
      setActiveFilterId(res.filter.id);
      onNotify(`Saved custom filter "${res.filter.name}"`);
    } catch (err) {
      onNotify((err as Error).message, true);
    }
  };

  const filteredLogs = useMemo(() => {
    let re: RegExp | null = null;
    if (search.trim() && useRegex) {
      try {
        re = new RegExp(search.trim(), 'i');
      } catch {
        re = null;
      }
    }
    const q = search.trim().toLowerCase();
    const pidQ = pidFilter.trim();
    const tagQ = tagFilter.trim().toLowerCase();
    const tsQ = timestampQuery.trim();

    return logs.filter((entry) => {
      if (levelFilter !== 'ALL' && entry.level !== levelFilter) return false;
      if (pidQ && !entry.pid.includes(pidQ)) return false;
      if (tagQ && !entry.tag.toLowerCase().includes(tagQ)) return false;
      if (tsQ && !entry.timestamp.includes(tsQ)) return false;
      if (!q) return true;
      if (re) return re.test(entry.tag) || re.test(entry.message) || re.test(entry.raw);
      return entry.tag.toLowerCase().includes(q) || entry.message.toLowerCase().includes(q) || entry.raw.toLowerCase().includes(q);
    });
  }, [logs, levelFilter, search, useRegex, pidFilter, tagFilter, timestampQuery]);

  const exportLogs = (format: 'txt' | 'json' | 'csv') => {
    let content = '';
    let mime = 'text/plain;charset=utf-8';
    if (format === 'json') {
      content = JSON.stringify({ logs: filteredLogs, unifiedEvents: events }, null, 2);
      mime = 'application/json';
    } else if (format === 'csv') {
      const rows = ['timestamp,level,pid,tag,message'];
      for (const l of filteredLogs) {
        rows.push(`"${l.timestamp}","${l.level}","${l.pid}","${l.tag.replace(/"/g, '""')}","${l.message.replace(/"/g, '""')}"`);
      }
      content = rows.join('\n');
      mime = 'text/csv';
    } else {
      content = filteredLogs.map((l) => l.raw || `${l.timestamp} ${l.level}/${l.tag}: ${l.message}`).join('\n');
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `autolab-${targetSource}-logs.${format}`;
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
          <span className="mono" style={{ color: '#38bdf8' }}>{shortClass}</span>
          {label && <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>"{label}"</span>}
        </div>
        {node.children.map((c) => renderTreeNode(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="tab-body">
      <div className="page-header">
        <div>
          <h1 className="page-title">Logcat &amp; Unified Diagnostics</h1>
          <div className="page-sub">Live Android Logcat, iOS Syslog, automotive presets, UI inspector, and correlated bench events</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button className={`btn btn-sm ${subTab === 'stream' ? 'btn-primary' : ''}`} onClick={() => setSubTab('stream')}>
            <Terminal size={12} /> Live Device Logs
          </button>
          <button className={`btn btn-sm ${subTab === 'unified' ? 'btn-primary' : ''}`} onClick={() => { setSubTab('unified'); loadFiltersAndEvents(); }}>
            Unified Bench Events ({events.length})
          </button>
          <button className={`btn btn-sm ${subTab === 'ui' ? 'btn-primary' : ''}`} onClick={() => setSubTab('ui')}>
            <Layers size={12} /> HU UI Hierarchy
          </button>
          <button className={`btn btn-sm ${subTab === 'toggles' ? 'btn-primary' : ''}`} onClick={() => setSubTab('toggles')}>
            <Sliders size={12} /> Debug Toggles
          </button>
          <button className={`btn btn-sm ${subTab === 'shell' ? 'btn-primary' : ''}`} onClick={() => setSubTab('shell')}>
            Quick ADB Shell
          </button>
        </div>
      </div>

      {subTab === 'stream' && (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
              <button
                className={`btn btn-sm ${targetSource === 'android' ? 'btn-primary' : ''}`}
                style={{ borderRadius: 0, border: 'none' }}
                onClick={() => setTargetSource('android')}
              >
                Android HU ({androidDevice?.name || 'None'})
              </button>
              <button
                className={`btn btn-sm ${targetSource === 'ios' ? 'btn-primary' : ''}`}
                style={{ borderRadius: 0, border: 'none' }}
                onClick={() => setTargetSource('ios')}
              >
                iPhone ({iosDevice?.name || 'None'})
              </button>
            </div>

            <button className="btn btn-sm" onClick={() => setPaused((p) => !p)}>
              {paused ? <Play size={12} /> : <Pause size={12} />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            <button
              className="btn btn-sm"
              onClick={async () => {
                setLogs([]);
                if (activeDevice?.platform === 'android') {
                  await api.applyDebugToggle(activeDevice.id, 'clearLogcat', true).catch(() => {});
                }
              }}
            >
              <Trash2 size={12} /> Clear
            </button>
            <select className="input" style={{ width: 78 }} value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              {LEVELS.map((l) => (
                <option key={l} value={l}>{l === 'ALL' ? 'All Lvl' : l}</option>
              ))}
            </select>
            <input className="input" style={{ flex: 1, minWidth: 160 }} placeholder="Search text or regex..." value={search} onChange={(e) => setSearch(e.target.value)} />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={useRegex} onChange={(e) => setUseRegex(e.target.checked)} /> Regex
            </label>
            <input className="input mono" style={{ width: 78 }} placeholder="PID" value={pidFilter} onChange={(e) => setPidFilter(e.target.value)} />
            <input className="input mono" style={{ width: 110 }} placeholder="Tag / Pkg" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} />
            <input className="input mono" style={{ width: 100 }} placeholder="Time HH:MM" value={timestampQuery} onChange={(e) => setTimestampQuery(e.target.value)} />
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11.5 }}>
              <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} /> Auto
            </label>
            <button className="btn btn-sm" onClick={handleSaveCustomFilter} title="Save current filter to SQLite">
              <Save size={12} /> Save Filter
            </button>
            <button className="btn btn-sm" onClick={() => exportLogs('txt')}><Download size={12} /> TXT</button>
            <button className="btn btn-sm" onClick={() => exportLogs('json')}>JSON</button>
            <button className="btn btn-sm" onClick={() => exportLogs('csv')}>CSV</button>
          </div>

          {/* Automotive & Custom Presets */}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>PRESETS:</span>
            {filters.map((f) => (
              <span key={f.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                <button className={`chip ${activeFilterId === f.id ? 'active' : ''}`} onClick={() => applyPreset(f)}>
                  {f.name}
                </button>
                {!f.isBuiltin && (
                  <button
                    className="btn btn-sm btn-icon"
                    style={{ padding: 2 }}
                    onClick={async () => {
                      await api.deleteLogFilter(f.id);
                      setFilters((prev) => prev.filter((x) => x.id !== f.id));
                    }}
                  >
                    <Trash2 size={10} />
                  </button>
                )}
              </span>
            ))}
          </div>

          <div ref={logBoxRef} className="log-stream">
            {!activeDevice || activeDevice.status !== 'online' ? (
              <div style={{ color: 'var(--text-muted)', padding: 20 }}>
                Select an online {targetSource === 'android' ? 'Android Head Unit' : 'iPhone'} to stream live logs.
              </div>
            ) : filteredLogs.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', padding: 12 }}>
                Waiting for matching log lines ({logs.length} total buffered)...
              </div>
            ) : (
              filteredLogs.map((entry, idx) => {
                const isCrash = entry.level === 'E' || entry.level === 'F' || /exception|fatal|anr|crash/i.test(entry.message);
                return (
                  <div key={idx} className={`log-row lvl-${entry.level} ${isCrash ? 'highlight' : ''}`}>
                    <span style={{ color: 'var(--text-muted)' }}>{entry.timestamp || '—'}</span>
                    <span style={{ fontWeight: 700 }}>{entry.level}</span>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={entry.tag}>
                      {entry.tag}
                      {entry.pid ? `(${entry.pid})` : ''}
                    </span>
                    <span>{entry.message}</span>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {subTab === 'unified' && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Source</th>
                <th>Category</th>
                <th>Level</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {events.map((ev) => (
                <tr key={ev.id}>
                  <td className="mono">{ev.timestamp.slice(0, 19).replace('T', ' ')}</td>
                  <td className="mono">{ev.source}</td>
                  <td><span className="status-pill offline">{ev.category}</span></td>
                  <td><span className={`lvl-${ev.level}`} style={{ fontWeight: 700 }}>{ev.level}</span></td>
                  <td>{ev.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'ui' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn btn-sm btn-primary"
              disabled={!androidDevice || androidDevice.status !== 'online' || capturingUi}
              onClick={async () => {
                setCapturingUi(true);
                try { await onCaptureUi(); } finally { setCapturingUi(false); }
              }}
            >
              <RefreshCw size={12} />
              {capturingUi ? 'Dumping UIAutomator...' : 'Capture Android HU UI Hierarchy'}
            </button>
          </div>
          <div className="grid-2" style={{ flex: 1, minHeight: 0 }}>
            <div className="panel-card" style={{ overflow: 'auto' }}>
              {uiTree ? renderTreeNode(uiTree) : <div style={{ color: 'var(--text-muted)' }}>Capture UI hierarchy to inspect view nodes.</div>}
            </div>
            <div className="panel-card" style={{ overflow: 'auto' }}>
              {selectedUiNode ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <strong>Selected Node</strong>
                  <div className="mono">Class: {selectedUiNode.className}</div>
                  <div className="mono">ID: {selectedUiNode.resourceId || '—'}</div>
                  <div className="mono">Text: {selectedUiNode.text || '—'}</div>
                  <div className="mono">Desc: {selectedUiNode.contentDesc || '—'}</div>
                  <div className="mono">Bounds: {selectedUiNode.boundsRaw}</div>
                  {selectedUiNode.bounds && androidDevice && (
                    <button
                      className="btn btn-sm btn-primary"
                      style={{ alignSelf: 'flex-start', marginTop: 6 }}
                      onClick={() =>
                        api.sendInput(androidDevice.id, {
                          type: 'tap',
                          x: selectedUiNode.bounds!.centerX,
                          y: selectedUiNode.bounds!.centerY
                        })
                      }
                    >
                      Tap Node Center ({selectedUiNode.bounds.centerX}, {selectedUiNode.bounds.centerY})
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ color: 'var(--text-muted)' }}>Select a UI node on the tree or screen overlay.</div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'toggles' && androidDevice && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {[
            { key: 'layoutBounds', label: 'Show Layout Bounds' },
            { key: 'gpuOverdraw', label: 'GPU Overdraw Debug' },
            { key: 'pointerLocation', label: 'Pointer Location' },
            { key: 'darkMode', label: 'Night / Dark Mode' },
            { key: 'stayAwake', label: 'Stay Awake on USB' }
          ].map((item) => {
            const k = item.key as keyof typeof toggles;
            return (
              <div key={item.key} className="panel-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>{item.label}</span>
                <button
                  className={`btn btn-sm ${toggles[k] ? 'btn-primary' : ''}`}
                  onClick={async () => {
                    const next = !toggles[k];
                    try {
                      await api.applyDebugToggle(androidDevice.id, k, next);
                      setToggles((p) => ({ ...p, [k]: next }));
                      onNotify(`${item.label}: ${next ? 'ON' : 'OFF'}`);
                    } catch (err) {
                      onNotify((err as Error).message, true);
                    }
                  }}
                >
                  {toggles[k] ? 'ON' : 'OFF'}
                </button>
              </div>
            );
          })}
          <div className="panel-card" style={{ gridColumn: '1 / -1', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>Simulate Battery Level: {batterySlider}%</span>
            <input type="range" min={0} max={100} value={batterySlider} onChange={(e) => setBatterySlider(Number(e.target.value))} />
            <button className="btn btn-sm btn-primary" onClick={() => api.applyDebugToggle(androidDevice.id, 'batteryLevel', batterySlider)}>Apply</button>
            <button className="btn btn-sm" onClick={() => api.applyDebugToggle(androidDevice.id, 'batteryReset', true)}>Reset</button>
          </div>
        </div>
      )}

      {subTab === 'shell' && androidDevice && (
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: 1, minHeight: 0 }}>
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const res = await api.runShell(androidDevice.id, shellCmd);
                setShellOut([res.stdout, res.stderr].filter(Boolean).join('\n'));
              } catch (err) {
                onNotify((err as Error).message, true);
              }
            }}
          >
            <input className="input mono" value={shellCmd} onChange={(e) => setShellCmd(e.target.value)} />
            <button className="btn btn-sm btn-primary" type="submit"><Plus size={12} /> Run</button>
          </form>
          <pre className="log-stream" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{shellOut || 'Run any Android HU ADB shell command.'}</pre>
        </div>
      )}
    </div>
  );
}
