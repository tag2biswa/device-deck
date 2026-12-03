import { Camera, Cpu, Play, RefreshCw, ShieldAlert, Smartphone, Square } from 'lucide-react';
import { useState } from 'react';
import type { EnvironmentCapabilities, ManagedDevice, ScreenCaptureResult } from '../../../shared/types/device';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  capabilities: EnvironmentCapabilities | null;
  onSelectAndroid: (id: string) => void;
  onSelectIos: (id: string) => void;
  onRefresh: () => void;
}

export function DeviceWorkspacePage({
  devices,
  androidDevice,
  iosDevice,
  capabilities,
  onSelectAndroid,
  onSelectIos,
  onRefresh
}: Props) {
  const [androidShot, setAndroidShot] = useState<ScreenCaptureResult | null>(null);
  const [androidCaptureBusy, setAndroidCaptureBusy] = useState(false);
  const [androidError, setAndroidError] = useState<string | null>(null);
  const [androidMirrorRequested, setAndroidMirrorRequested] = useState(false);

  const [iosMessage, setIosMessage] = useState<string | null>(null);

  const androidDevices = devices.filter((d) => d.platform === 'android');
  const iosDevices = devices.filter((d) => d.platform === 'ios');

  const handleAndroidScreenshot = async () => {
    if (!androidDevice) return;
    setAndroidCaptureBusy(true);
    setAndroidError(null);
    try {
      const shot = await getAutolabApi().captureScreenshot(androidDevice.id);
      setAndroidShot(shot);
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to capture Android screenshot');
    } finally {
      setAndroidCaptureBusy(false);
    }
  };

  const handleToggleAndroidMirror = async () => {
    if (!androidDevice) return;
    if (!capabilities?.scrcpy.available) {
      setAndroidError(
        capabilities?.scrcpy.reason ?? 'scrcpy is not installed. Use Capture Screenshot for real PNG frames in Phase 1.'
      );
      return;
    }
    setAndroidError(null);
    const api = getAutolabApi();
    try {
      if (!androidMirrorRequested) {
        const res = await api.startAndroidMirror(androidDevice.id);
        if (!res.ok) {
          setAndroidError(res.message);
          return;
        }
        setAndroidMirrorRequested(true);
      } else {
        await api.stopAndroidMirror(androidDevice.id);
        setAndroidMirrorRequested(false);
      }
    } catch (err) {
      setAndroidError(err instanceof Error ? err.message : 'Failed to toggle scrcpy mirror');
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-5 py-2.5">
        <div>
          <h1 className="text-sm font-bold text-slate-100">Dual-Device Workspace</h1>
          <p className="text-[11px] text-slate-400">
            Independent real-device panels for Android Automotive Head Unit and Apple iPhone / CarPlay
          </p>
        </div>
        <button
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Scan Fleet
        </button>
      </div>

      <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2">
        {/* LEFT PANEL: ANDROID HEAD UNIT */}
        <section className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-blue-300">
                Android Head Unit
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={androidDevice?.id ?? ''}
                onChange={(e) => onSelectAndroid(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              >
                <option value="">-- Select Android Device --</option>
                {androidDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.connectionState})
                  </option>
                ))}
              </select>
              <StatusPill state={androidDevice?.connectionState ?? 'offline'} label={androidDevice?.connectionState ?? 'none'} />
            </div>
          </div>

          {/* Device-Specific Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2">
            <div className="flex items-center gap-2">
              <button
                onClick={() => void handleToggleAndroidMirror()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online'}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                {androidMirrorRequested ? <Square className="h-3 w-3 text-rose-400" /> : <Play className="h-3 w-3 text-emerald-400" />}
                {androidMirrorRequested ? 'Stop Stream' : 'Start Mirror'}
              </button>
              <button
                onClick={() => void handleAndroidScreenshot()}
                disabled={!androidDevice || androidDevice.connectionState !== 'online' || androidCaptureBusy}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
                {androidCaptureBusy ? 'Capturing...' : 'Capture Screenshot'}
              </button>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              scrcpy: {capabilities?.scrcpy.available ? 'Detected' : 'Not Installed'}
            </span>
          </div>

          {/* Screen Visualization Area */}
          <div className="flex flex-1 flex-col items-center justify-center bg-slate-950 p-4 min-h-[320px]">
            {!androidDevice ? (
              <div className="max-w-sm rounded-xl border border-dashed border-slate-800 p-6 text-center">
                <Cpu className="mx-auto h-8 w-8 text-slate-600" />
                <div className="mt-2 text-sm font-semibold text-slate-300">No Android Head Unit Connected</div>
                <p className="mt-1 text-xs text-slate-500">
                  Connect an Android device via USB debugging or pair ADB over Wi-Fi in Device Manager. Simulated screens are never shown as live hardware.
                </p>
              </div>
            ) : androidDevice.connectionState !== 'online' ? (
              <div className="max-w-sm rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-center">
                <div className="text-sm font-semibold text-amber-200">
                  {androidDevice.name} is {androidDevice.connectionState}
                </div>
                <p className="mt-1 text-xs text-amber-300/80">
                  {androidDevice.connectionState === 'unauthorized'
                    ? 'Accept the "Allow USB debugging?" authorization prompt on the Head Unit.'
                    : 'Verify USB cable or ADB Wi-Fi connectivity.'}
                </p>
              </div>
            ) : androidShot ? (
              <div className="flex flex-col items-center gap-2">
                <img
                  src={androidShot.dataUrl}
                  alt={androidDevice.name}
                  className="max-h-[420px] rounded-xl border border-slate-800 bg-black object-contain shadow-2xl"
                />
                <span className="font-mono text-[11px] text-slate-500">
                  Real ADB Screenshot · {androidShot.byteLength.toLocaleString()} bytes · {androidShot.capturedAt.slice(11, 19)}
                </span>
              </div>
            ) : (
              <div className="max-w-sm rounded-xl border border-slate-800 bg-slate-900/60 p-6 text-center">
                <Camera className="mx-auto h-8 w-8 text-blue-400" />
                <div className="mt-2 text-sm font-semibold text-slate-200">{androidDevice.name} Ready</div>
                <p className="mt-1 text-xs text-slate-400">
                  Click <strong>Capture Screenshot</strong> to fetch a live PNG frame from the connected device via ADB. Live scrcpy streaming integrates in Phase 2.
                </p>
              </div>
            )}

            {androidError && (
              <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                {androidError}
              </div>
            )}
          </div>

          {/* Device Info Footer */}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-4 py-3 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-500">Serial</div>
              <div className="truncate font-mono text-slate-200">{androidDevice?.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">OS / SDK</div>
              <div className="truncate font-mono text-slate-200">
                {androidDevice?.osVersion ?? '—'} {androidDevice?.sdkVersion ? `(API ${androidDevice.sdkVersion})` : ''}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Resolution</div>
              <div className="truncate font-mono text-slate-200">{androidDevice?.resolution ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Transport</div>
              <div className="truncate font-mono uppercase text-slate-200">{androidDevice?.connectionType ?? '—'}</div>
            </div>
          </div>
        </section>

        {/* RIGHT PANEL: IPHONE / CARPLAY */}
        <section className="flex flex-col rounded-xl border border-slate-800 bg-slate-900/60 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-emerald-400" />
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                iPhone / CarPlay
              </span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={iosDevice?.id ?? ''}
                onChange={(e) => onSelectIos(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
              >
                <option value="">-- Select iPhone --</option>
                {iosDevices.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.connectionState})
                  </option>
                ))}
              </select>
              <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice?.connectionState ?? 'none'} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/60 px-4 py-2">
            <div className="flex items-center gap-2">
              <button
                disabled
                title="Live iOS framebuffer mirroring is not supported over plain USB"
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-500 cursor-not-allowed"
              >
                <Play className="h-3 w-3" />
                Start Mirror (Unsupported)
              </button>
              <button
                onClick={() =>
                  setIosMessage(
                    iosDevice?.capabilities.screenCapture.reason ??
                      'iPhone screenshot requires libimobiledevice (`idevicescreenshot`) and a mounted Developer Disk Image.'
                  )
                }
                disabled={!iosDevice}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
              >
                <Camera className="h-3.5 w-3.5" />
                Capture Screenshot
              </button>
            </div>
            <span className="font-mono text-[11px] text-slate-400">
              libimobiledevice: {capabilities?.ios.ideviceIdAvailable ? 'Detected' : 'Missing'}
            </span>
          </div>

          <div className="flex flex-1 flex-col items-center justify-center bg-slate-950 p-4 min-h-[320px]">
            <div className="max-w-md rounded-xl border border-slate-800 bg-slate-900/70 p-5">
              <div className="flex items-center gap-2 text-amber-300">
                <ShieldAlert className="h-5 w-5 shrink-0" />
                <span className="text-sm font-semibold">
                  {iosDevice ? `${iosDevice.name} — iOS Capability Status` : 'No iPhone Connected'}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-300">
                {capabilities?.ios.limitationsSummary ??
                  'Apple iOS restricts headless framebuffer mirroring, USB remote touch injection, and CarPlay UI automation.'}
              </p>
              {capabilities && capabilities.ios.missingTools.length > 0 && (
                <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Missing Host Prerequisites
                  </div>
                  <ul className="mt-1.5 space-y-1 font-mono text-[11px] text-amber-200">
                    {capabilities.ios.missingTools.map((tool) => (
                      <li key={tool}>• {tool}</li>
                    ))}
                  </ul>
                </div>
              )}
              {iosMessage && <div className="mt-3 text-xs text-amber-300">{iosMessage}</div>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-slate-800 bg-slate-900/90 px-4 py-3 text-xs sm:grid-cols-4">
            <div>
              <div className="text-[10px] uppercase text-slate-500">UDID</div>
              <div className="truncate font-mono text-slate-200">{iosDevice?.serial ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">iOS Version</div>
              <div className="truncate font-mono text-slate-200">{iosDevice?.osVersion ?? '—'}</div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Trust / Pair</div>
              <div className="truncate font-mono text-slate-200">
                {iosDevice ? (iosDevice.paired ? 'Trusted' : 'Unpaired') : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase text-slate-500">Transport</div>
              <div className="truncate font-mono uppercase text-slate-200">{iosDevice?.connectionType ?? '—'}</div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
