import { Activity, Bluetooth, CheckCircle2, Cpu, Play, RefreshCw, Smartphone, Terminal, Wrench, XCircle } from 'lucide-react';
import type { Capabilities, Device, NavSection, TestRun } from '../types';

interface Props {
  devices: Device[];
  capabilities: Capabilities | null;
  runs: TestRun[];
  androidDevice: Device | null;
  iosDevice: Device | null;
  onNavigate: (section: NavSection) => void;
  onRefresh: () => void;
  onQuickStartBtWorkflow: () => void;
}

export function DashboardView({
  devices,
  capabilities,
  runs,
  androidDevice,
  iosDevice,
  onNavigate,
  onRefresh,
  onQuickStartBtWorkflow
}: Props) {
  const onlineCount = devices.filter((d) => d.status === 'online').length;
  const passedRuns = runs.filter((r) => r.status === 'passed').length;

  const toolRows = [
    { label: 'Android ADB', ok: Boolean(capabilities?.android.adb), detail: capabilities?.android.adbPath || 'Not found' },
    { label: 'scrcpy Mirroring', ok: Boolean(capabilities?.android.scrcpy), detail: capabilities?.android.scrcpyPath || 'Optional (brew install scrcpy)' },
    { label: 'Android Emulator', ok: Boolean(capabilities?.android.emulator), detail: capabilities?.android.emulatorPath || 'Not found' },
    { label: 'libimobiledevice (iOS USB)', ok: Boolean(capabilities?.ios.libimobiledevice), detail: capabilities?.ios.libimobiledevice ? 'Available' : 'Install via brew install libimobiledevice' },
    { label: 'Xcode simctl / devicectl', ok: Boolean(capabilities?.ios.simctl || capabilities?.ios.devicectl), detail: capabilities?.ios.simctl ? 'Active' : 'CommandLineTools only (no full Xcode)' },
    { label: 'WebDriverAgent (iOS XCTest)', ok: Boolean(capabilities?.ios.wdaReachable), detail: capabilities?.ios.wdaEndpoint || 'Not configured' }
  ];

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">AutoLab Engineering Dashboard</h1>
          <div className="page-sub">Automotive Dual-Device Workstation · One screen, two devices, unified automation</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-sm" onClick={onRefresh}>
            <RefreshCw size={13} />
            Scan Devices
          </button>
          <button className="btn btn-sm btn-primary" onClick={() => onNavigate('workspace')}>
            <Play size={13} />
            Open Dual Workspace
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid-4">
        <div className="panel-card">
          <div className="page-sub">Connected Devices</div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{onlineCount} <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>/ {devices.length}</span></div>
        </div>
        <div className="panel-card">
          <div className="page-sub">Android Head Unit</div>
          <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6 }}>{androidDevice ? androidDevice.name : 'Not Attached'}</div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{androidDevice?.osVersion || 'Connect USB / Wi-Fi ADB'}</div>
        </div>
        <div className="panel-card">
          <div className="page-sub">iPhone / CarPlay</div>
          <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6 }}>{iosDevice ? iosDevice.name : 'Not Attached'}</div>
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{iosDevice?.osVersion || 'Connect USB iPhone / Simulator'}</div>
        </div>
        <div className="panel-card">
          <div className="page-sub">Test Executions</div>
          <div style={{ fontSize: 24, fontWeight: 700, marginTop: 4 }}>{passedRuns} <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>passed / {runs.length} runs</span></div>
        </div>
      </div>

      <div className="grid-2">
        {/* Dual Slot Summary */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Activity size={15} color="#38bdf8" />
              Active Bench Pair
            </strong>
            <button className="btn btn-sm" onClick={onQuickStartBtWorkflow}>
              <Bluetooth size={13} />
              Run BT Pairing Test
            </button>
          </div>
          <div className="grid-2">
            <div className="device-card" onClick={() => onNavigate('workspace')}>
              <div className="device-card-top">
                <span className="device-title"><Cpu size={14} color="#60a5fa" /> Android HU</span>
                <span className={`status-pill ${androidDevice?.status || 'offline'}`}>{androidDevice?.status || 'absent'}</span>
              </div>
              <div style={{ fontWeight: 600 }}>{androidDevice?.name || 'No Android HU detected'}</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {androidDevice ? `${androidDevice.serial} · ${androidDevice.resolution || '—'}` : 'Plug in USB ADB or pair Wi-Fi in Device Manager'}
              </div>
            </div>
            <div className="device-card" onClick={() => onNavigate('workspace')}>
              <div className="device-card-top">
                <span className="device-title"><Smartphone size={14} color="#34d399" /> iPhone / CarPlay</span>
                <span className={`status-pill ${iosDevice?.status || 'offline'}`}>{iosDevice?.status || 'absent'}</span>
              </div>
              <div style={{ fontWeight: 600 }}>{iosDevice?.name || 'No iPhone detected'}</div>
              <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {iosDevice ? `${iosDevice.osVersion || ''} · ${iosDevice.trustState || iosDevice.kind}` : 'Connect iPhone over USB (requires libimobiledevice)'}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" onClick={() => onNavigate('files')}>File Explorer</button>
            <button className="btn btn-sm" onClick={() => onNavigate('apps')}>Application Manager</button>
            <button className="btn btn-sm" onClick={() => onNavigate('logs')}><Terminal size={12} /> Logcat &amp; Diagnostics</button>
            <button className="btn btn-sm" onClick={() => onNavigate('automation')}>Automation Studio</button>
          </div>
        </div>

        {/* Workstation Tooling */}
        <div className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <strong style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <Wrench size={15} color="#a78bfa" />
            Host Toolchain &amp; Adapter Readiness
          </strong>
          {toolRows.map((row) => (
            <div key={row.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '4px 0', borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {row.ok ? <CheckCircle2 size={14} color="#22c55e" /> : <XCircle size={14} color="#f59e0b" />}
                {row.label}
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.detail}>
                {row.detail}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Runs */}
      <div className="panel-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <strong>Recent Automation Executions</strong>
          <button className="btn btn-sm" onClick={() => onNavigate('history')}>View All History</button>
        </div>
        {runs.length === 0 ? (
          <div style={{ color: 'var(--text-muted)' }}>No test runs executed yet. Launch a scenario from Automation Studio.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Workflow</th>
                  <th>Android HU</th>
                  <th>iPhone</th>
                  <th>Status</th>
                  <th>Duration</th>
                  <th>Started</th>
                </tr>
              </thead>
              <tbody>
                {runs.slice(0, 6).map((r) => (
                  <tr key={r.id} style={{ cursor: 'pointer' }} onClick={() => onNavigate('history')}>
                    <td style={{ fontWeight: 600 }}>{r.workflowName}</td>
                    <td className="mono">{r.androidDevice?.name || '—'}</td>
                    <td className="mono">{r.iosDevice?.name || '—'}</td>
                    <td><span className={`status-pill ${r.status}`}>{r.status}</span></td>
                    <td className="mono">{r.durationMs ? `${r.durationMs} ms` : '—'}</td>
                    <td className="mono">{r.startedAt.slice(0, 19).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
