import { Battery, Cpu, Play, RefreshCw, Smartphone, Square, Wifi } from 'lucide-react';
import { useState } from 'react';
import type { Capabilities, Device } from '../types';

interface Props {
  devices: Device[];
  selectedId: string | null;
  capabilities: Capabilities | null;
  loading: boolean;
  onSelect: (device: Device) => void;
  onRefresh: () => void;
  onStart: (device: Device) => Promise<void>;
  onStop: (device: Device) => Promise<void>;
  onConnectWireless: (hostPort: string) => Promise<void>;
  onPairWireless: (hostPort: string, code: string) => Promise<void>;
}

export function DeviceSidebar({
  devices,
  selectedId,
  capabilities,
  loading,
  onSelect,
  onRefresh,
  onStart,
  onStop,
  onConnectWireless,
  onPairWireless
}: Props) {
  const [showWireless, setShowWireless] = useState(false);
  const [hostPort, setHostPort] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const androidDevices = devices.filter((d) => d.platform === 'android');
  const iosDevices = devices.filter((d) => d.platform === 'ios');

  const handleAction = async (e: React.MouseEvent, device: Device, fn: (d: Device) => Promise<void>) => {
    e.stopPropagation();
    setBusyId(device.id);
    try {
      await fn(device);
    } finally {
      setBusyId(null);
    }
  };

  const renderCard = (device: Device) => {
    const isActive = device.id === selectedId;
    const isVirtual = device.kind === 'emulator' || device.kind === 'simulator';
    const isBusy = busyId === device.id;

    return (
      <div
        key={device.id}
        className={`device-card ${isActive ? 'active' : ''}`}
        onClick={() => onSelect(device)}
      >
        <div className="device-card-top">
          <div className="device-title">
            {isVirtual ? <Cpu size={14} color="#60a5fa" /> : <Smartphone size={14} color="#34d399" />}
            <span title={device.name}>{device.name}</span>
          </div>
          <span className={`status-pill ${device.status}`}>
            <span className="dot" />
            {device.status}
          </span>
        </div>

        <div className="device-sub">
          <span>
            {device.osVersion || device.kind}
            {device.resolution ? ` · ${device.resolution}` : ''}
          </span>
          {typeof device.batteryLevel === 'number' && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
              <Battery size={11} />
              {device.batteryLevel}%
            </span>
          )}
        </div>

        {isVirtual && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
            <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
              {device.serial || device.udid?.slice(0, 12)}
            </span>
            {device.status === 'offline' ? (
              <button
                className="btn btn-sm btn-primary"
                disabled={isBusy}
                onClick={(e) => handleAction(e, device, onStart)}
              >
                <Play size={11} />
                {isBusy ? 'Starting...' : 'Start'}
              </button>
            ) : (
              <button
                className="btn btn-sm btn-danger"
                disabled={isBusy}
                onClick={(e) => handleAction(e, device, onStop)}
              >
                <Square size={10} />
                {isBusy ? 'Stopping...' : 'Stop'}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className="sidebar">
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 12px',
          borderBottom: '1px solid var(--border)',
          gap: 6
        }}
      >
        <span style={{ fontWeight: 600 }}>Connected Devices</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className="btn btn-sm"
            title="Wireless ADB Connect / Pair"
            onClick={() => setShowWireless((v) => !v)}
          >
            <Wifi size={12} />
            Wi-Fi
          </button>
          <button className="btn btn-sm btn-icon" title="Refresh Devices" onClick={onRefresh} disabled={loading}>
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      {showWireless && (
        <div style={{ padding: 10, borderBottom: '1px solid var(--border)', background: 'rgba(59,130,246,0.06)' }}>
          <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6 }}>Wireless ADB Connect / Pair</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <input
              className="input"
              placeholder="IP:Port (e.g. 192.168.1.42:5555)"
              value={hostPort}
              onChange={(e) => setHostPort(e.target.value)}
            />
            <input
              className="input"
              placeholder="Pairing code (optional, Android 11+)"
              value={pairCode}
              onChange={(e) => setPairCode(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-sm btn-primary"
                style={{ flex: 1 }}
                disabled={!hostPort.trim()}
                onClick={async () => {
                  if (pairCode.trim()) {
                    await onPairWireless(hostPort.trim(), pairCode.trim());
                  } else {
                    await onConnectWireless(hostPort.trim());
                  }
                  setShowWireless(false);
                }}
              >
                {pairCode.trim() ? 'Pair' : 'Connect'}
              </button>
              <button className="btn btn-sm" onClick={() => setShowWireless(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="sidebar-section">
        <div className="section-header">
          <span>Android ({androidDevices.length})</span>
        </div>
        {androidDevices.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 4px 12px' }}>
            No Android devices or AVDs found. Connect via USB, Wi-Fi, or start an emulator.
          </div>
        ) : (
          androidDevices.map(renderCard)
        )}

        <div className="section-header">
          <span>iOS ({iosDevices.length})</span>
        </div>
        {iosDevices.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 4px' }}>
            {capabilities?.ios.simctl
              ? 'No iOS Simulators or physical devices found.'
              : 'Install Xcode & run xcode-select to unlock iOS Simulators and devicectl.'}
          </div>
        ) : (
          iosDevices.map(renderCard)
        )}
      </div>

      {capabilities && (
        <div className="cap-grid">
          <div className="cap-row">
            <span>Android ADB / Emulator</span>
            <span style={{ color: capabilities.android.adb ? 'var(--green)' : 'var(--amber)' }}>
              {capabilities.android.adb ? 'Ready' : 'Missing'} · {capabilities.android.emulator ? 'AVD' : 'No AVD'}
            </span>
          </div>
          <div className="cap-row">
            <span>iOS simctl / devicectl / idb</span>
            <span style={{ color: capabilities.ios.simctl ? 'var(--green)' : 'var(--text-muted)' }}>
              {capabilities.ios.simctl ? 'simctl' : 'No Xcode'} · {capabilities.ios.idb ? 'idb' : 'No idb'}
            </span>
          </div>
        </div>
      )}
    </aside>
  );
}
