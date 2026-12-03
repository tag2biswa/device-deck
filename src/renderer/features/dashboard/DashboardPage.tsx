import { Activity, Columns2, Cpu, RefreshCw, Smartphone, Terminal, Workflow } from 'lucide-react';
import type {
  DeviceLifecycleEvent,
  EnvironmentCapabilities,
  ManagedDevice,
  NavSectionId
} from '../../../shared/types/device';
import { StatusPill } from '../../components/StatusPill';

interface Props {
  devices: ManagedDevice[];
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  capabilities: EnvironmentCapabilities | null;
  events: DeviceLifecycleEvent[];
  onRefresh: () => void;
  onNavigate: (section: NavSectionId) => void;
}

export function DashboardPage({
  devices,
  androidDevice,
  iosDevice,
  capabilities,
  events,
  onRefresh,
  onNavigate
}: Props) {
  const connectedCount = devices.filter((d) => d.connectionState === 'online').length;

  return (
    <div className="flex-1 space-y-5 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-100">AutoLab Dashboard</h1>
          <p className="text-xs text-slate-400">
            Automotive dual-device bench overview — Android Head Unit &amp; Apple iPhone / CarPlay
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Devices
          </button>
          <button
            onClick={() => onNavigate('workspace')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500"
          >
            <Columns2 className="h-3.5 w-3.5" />
            Open Dual Workspace
          </button>
        </div>
      </div>

      {/* Top KPI Row */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Connected Devices</span>
            <Activity className="h-4 w-4 text-cyan-400" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-100">
            {connectedCount} <span className="text-sm font-normal text-slate-400">/ {devices.length} discovered</span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">Android Head Unit</span>
            <Cpu className="h-4 w-4 text-blue-400" />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-slate-100">
              {androidDevice ? androidDevice.name : 'No Android HU Connected'}
            </span>
            <StatusPill state={androidDevice?.connectionState ?? 'offline'} label={androidDevice?.connectionState ?? 'absent'} />
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {androidDevice
              ? `${androidDevice.serial} · ${androidDevice.osVersion ?? 'Android'}`
              : capabilities?.adb.available
                ? `ADB ready (${capabilities.adb.version ?? 'detected'})`
                : 'ADB unavailable'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-400">iPhone / CarPlay</span>
            <Smartphone className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-slate-100">
              {iosDevice ? iosDevice.name : 'No iPhone Connected'}
            </span>
            <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice?.connectionState ?? 'absent'} />
          </div>
          <div className="mt-1 font-mono text-[11px] text-slate-400">
            {iosDevice
              ? `${iosDevice.serial} · ${iosDevice.osVersion ?? 'iOS'}`
              : capabilities?.ios.ideviceIdAvailable
                ? 'libimobiledevice ready'
                : 'libimobiledevice not installed'}
          </div>
        </div>
      </div>

      {/* Quick Actions & Events */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <h2 className="text-sm font-semibold text-slate-200">Recent Device Events</h2>
          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
            {events.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                No device connection events recorded yet in this session.
              </div>
            ) : (
              events.slice(0, 12).map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 rounded-lg border border-slate-800/80 bg-slate-950/60 px-3 py-2 text-xs"
                >
                  <div>
                    <div className="font-medium text-slate-200">{ev.message}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-500">{ev.deviceId}</div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    {ev.timestamp.slice(11, 19)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <h2 className="text-sm font-semibold text-slate-200">Quick Actions</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                onClick={() => onNavigate('workspace')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Columns2 className="h-3.5 w-3.5 text-blue-400" />
                Dual-Device Workspace
              </button>
              <button
                onClick={() => onNavigate('devices')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Smartphone className="h-3.5 w-3.5 text-emerald-400" />
                Manage USB / Wi-Fi Devices
              </button>
              <button
                onClick={() => onNavigate('logs')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <Terminal className="h-3.5 w-3.5 text-amber-400" />
                Inspect Diagnostics
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-200">Recent Automation Executions</h2>
              <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-400">
                Phase 5
              </span>
            </div>
            <div className="mt-3 flex items-center gap-3 rounded-lg border border-dashed border-slate-800 p-4 text-xs text-slate-400">
              <Workflow className="h-5 w-5 shrink-0 text-slate-500" />
              <span>
                No automation runs yet. Cross-device workflow execution and SQLite test history are scheduled after the Phase 1 foundation.
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
