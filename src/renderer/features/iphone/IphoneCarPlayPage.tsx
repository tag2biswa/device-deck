import {
  Activity,
  AlertTriangle,
  Bot,
  Camera,
  CheckCircle2,
  Link2,
  Play,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Terminal,
  Trash2,
  Unlink
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  DiagnosticLogEntry,
  EnvironmentCapabilities,
  ManagedDevice,
  ScreenCaptureResult
} from '../../../shared/types/device';
import type {
  CarPlayConnectionState,
  CarPlayScenarioDefinition,
  CarPlayScenarioExecutionResult,
  CarPlayStateSnapshot,
  IosAutomationActionResult,
  IosAutomationScope,
  IosAutomationStatus,
  IosCrashReportItem,
  IosScreenVisualizationStatus
} from '../../../shared/types/iosCarplay';
import { StatusPill } from '../../components/StatusPill';
import { getAutolabApi, hasAutolabBridge } from '../../services/autolabClient';

interface Props {
  devices: ManagedDevice[];
  androidDevice: ManagedDevice | null;
  iosDevice: ManagedDevice | null;
  capabilities: EnvironmentCapabilities | null;
  onSelectIos: (id: string) => void;
  onRefresh: () => void;
  onOpenWorkspace: () => void;
}

const CARPLAY_STATES: CarPlayConnectionState[] = [
  'DISCONNECTED',
  'DEVICE_DETECTED',
  'CONNECTION_INITIATED',
  'AUTHENTICATION_PENDING',
  'CONNECTING',
  'CONNECTED',
  'DISCONNECTING',
  'CONNECTION_FAILED',
  'UNKNOWN'
];

export function IphoneCarPlayPage({
  devices,
  androidDevice,
  iosDevice,
  capabilities,
  onSelectIos,
  onRefresh,
  onOpenWorkspace
}: Props) {
  const [subTab, setSubTab] = useState<'manager' | 'carplay' | 'scenarios' | 'automation' | 'diagnostics'>('manager');
  const [banner, setBanner] = useState<string | null>(null);

  // iPhone screen & diagnostics
  const [screenStatus, setScreenStatus] = useState<IosScreenVisualizationStatus | null>(null);
  const [shot, setShot] = useState<ScreenCaptureResult | null>(null);
  const [syslogActive, setSyslogActive] = useState(false);
  const [syslogs, setSyslogs] = useState<DiagnosticLogEntry[]>([]);
  const [crashReports, setCrashReports] = useState<IosCrashReportItem[]>([]);

  // CarPlay state & scenarios
  const [carplayState, setCarplayState] = useState<CarPlayStateSnapshot | null>(null);
  const [manualState, setManualState] = useState<CarPlayConnectionState>('CONNECTED');
  const [manualNote, setManualNote] = useState('');
  const [scenarios, setScenarios] = useState<CarPlayScenarioDefinition[]>([]);
  const [scenarioResult, setScenarioResult] = useState<CarPlayScenarioExecutionResult | null>(null);

  // iOS Automation (WDA / Appium)
  const [autoStatus, setAutoStatus] = useState<IosAutomationStatus | null>(null);
  const [wdaUrl, setWdaUrl] = useState('http://127.0.0.1:8100');
  const [appiumUrl, setAppiumUrl] = useState('http://127.0.0.1:4723');
  const [autoScope, setAutoScope] = useState<IosAutomationScope>('iphone-ui');
  const [bundleId, setBundleId] = useState('com.apple.Preferences');
  const [tapCoords, setTapCoords] = useState({ x: 200, y: 400 });
  const [autoText, setAutoText] = useState('');
  const [elementQuery, setElementQuery] = useState('Settings');
  const [autoResult, setAutoResult] = useState<IosAutomationActionResult | null>(null);

  const iosDevices = devices.filter((d) => d.platform === 'ios');

  const refreshPhase4State = useCallback(async () => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();
    const [cp, scList, autoSt] = await Promise.all([
      api.getCarPlayState(),
      api.listCarPlayScenarios(),
      api.getIosAutomationStatus()
    ]);
    setCarplayState(cp);
    setScenarios(scList);
    setAutoStatus(autoSt);
    setWdaUrl(autoSt.wdaEndpoint);
    setAppiumUrl(autoSt.appiumEndpoint);

    if (iosDevice) {
      const st = await api.getIosScreenStatus(iosDevice.id);
      setScreenStatus(st);
    } else {
      setScreenStatus(null);
    }
  }, [iosDevice]);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    let cancelled = false;
    const api = getAutolabApi();
    void Promise.all([api.getCarPlayState(), api.listCarPlayScenarios(), api.getIosAutomationStatus()]).then(
      async ([cp, scList, autoSt]) => {
        if (cancelled) return;
        setCarplayState(cp);
        setScenarios(scList);
        setAutoStatus(autoSt);
        setWdaUrl(autoSt.wdaEndpoint);
        setAppiumUrl(autoSt.appiumEndpoint);
        if (iosDevice) {
          const st = await api.getIosScreenStatus(iosDevice.id);
          if (!cancelled) setScreenStatus(st);
        } else {
          setScreenStatus(null);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [iosDevice]);

  useEffect(() => {
    if (!hasAutolabBridge()) return;
    const api = getAutolabApi();

    const unsubCp = api.onCarPlayStateUpdated((snap) => setCarplayState(snap));
    const unsubSysBatch = api.onIosSyslogBatch((batch) => {
      if (iosDevice && batch.deviceId !== iosDevice.id) return;
      setSyslogs((prev) => [...prev, ...batch.entries].slice(-2000));
    });
    const unsubSysStatus = api.onIosSyslogStatus((st) => {
      if (iosDevice && st.deviceId !== iosDevice.id) return;
      setSyslogActive(st.active);
      if (st.error) setBanner(st.error);
    });

    return () => {
      unsubCp();
      unsubSysBatch();
      unsubSysStatus();
    };
  }, [iosDevice]);

  const handleScreenshot = async () => {
    if (!iosDevice) return;
    try {
      const res = await getAutolabApi().captureScreenshot(iosDevice.id);
      setShot(res);
      setBanner(`Captured iPhone screenshot (${Math.round(res.byteLength / 1024)} KB).`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Screenshot failed');
    }
  };

  return (
    <div className="flex flex-1 flex-col overflow-hidden p-4 gap-3">
      {/* Header & Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold text-slate-100">iPhone &amp; Apple CarPlay Center</h1>
          <p className="text-xs text-slate-400">
            iOS USB discovery, trust status, syslog/crash logs, CarPlay state monitor, scenarios &amp; XCUITest automation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {[
            { id: 'manager', label: 'iPhone Manager', icon: Smartphone },
            { id: 'carplay', label: 'CarPlay Monitor', icon: Link2 },
            { id: 'scenarios', label: 'Test Scenarios', icon: Play },
            { id: 'automation', label: 'iOS Automation', icon: Bot },
            { id: 'diagnostics', label: 'Syslog & Crashes', icon: Terminal }
          ].map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setSubTab(t.id as typeof subTab)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium ${
                  active
                    ? 'bg-emerald-600 text-white'
                    : 'border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" /> {t.label}
              </button>
            );
          })}
          <button
            onClick={() => {
              onRefresh();
              void refreshPhase4State();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* 3 Separate Connection Indicators Strip */}
      <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-xs sm:grid-cols-3">
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5">
          <span className="text-slate-400">1. HU ↔ Workstation (ADB)</span>
          <StatusPill state={androidDevice?.connectionState ?? 'offline'} label={androidDevice ? androidDevice.name : 'Disconnected'} />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5">
          <span className="text-slate-400">2. iPhone ↔ Workstation (USB)</span>
          <StatusPill state={iosDevice?.connectionState ?? 'offline'} label={iosDevice ? `${iosDevice.name} (${iosDevice.connectionState})` : 'None attached'} />
        </div>
        <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5">
          <span className="text-slate-400">3. iPhone ↔ HU (CarPlay)</span>
          <span
            className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
              carplayState?.state === 'CONNECTED'
                ? 'bg-emerald-500/20 text-emerald-300'
                : carplayState?.state === 'CONNECTION_FAILED'
                  ? 'bg-rose-500/20 text-rose-300'
                  : 'bg-slate-800 text-slate-300'
            }`}
          >
            {carplayState?.state ?? 'DISCONNECTED'} ({carplayState?.evidenceMode ?? 'inferred'})
          </span>
        </div>
      </div>

      {banner && (
        <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          <span>{banner}</span>
          <button onClick={() => setBanner(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: IPHONE DEVICE MANAGER */}
      {subTab === 'manager' && (
        <div className="flex-1 overflow-y-auto space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.4fr_1fr]">
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-100">Connected iPhones ({iosDevices.length})</h2>
                <button
                  onClick={onOpenWorkspace}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                >
                  Open Dual Workspace
                </button>
              </div>

              {iosDevices.length === 0 ? (
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-6 text-center text-xs text-slate-400 space-y-2">
                  <Smartphone className="mx-auto h-7 w-7 text-slate-600" />
                  <div className="font-semibold text-slate-200">No physical iPhone detected</div>
                  <p>
                    {capabilities?.ios.ideviceIdAvailable
                      ? 'Connect an unlocked iPhone via USB and tap "Trust This Computer" on the phone.'
                      : 'Install libimobiledevice on this Mac (`brew install libimobiledevice usbmuxd`) to enable iPhone USB discovery.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {iosDevices.map((d) => (
                    <div
                      key={d.id}
                      onClick={() => onSelectIos(d.id)}
                      className={`cursor-pointer rounded-xl border p-3 text-xs transition ${
                        iosDevice?.id === d.id
                          ? 'border-emerald-500/60 bg-emerald-500/10'
                          : 'border-slate-800 bg-slate-950 hover:bg-slate-900'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-100">{d.name}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {d.model} · {d.osVersion ?? 'iOS Unknown'} {d.buildNumber ? `(${d.buildNumber})` : ''} · {d.connectionType.toUpperCase()}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <StatusPill state={d.connectionState} label={d.paired ? 'Trusted' : 'Unpaired'} />
                          {!d.paired && (
                            <button
                              onClick={async (e) => {
                                e.stopPropagation();
                                const res = await getAutolabApi().pairIosDevice(d.id);
                                setBanner(res.message);
                                onRefresh();
                              }}
                              className="rounded bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                            >
                              Pair / Trust
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="mt-2 font-mono text-[10.5px] text-slate-500">UDID: {d.serial}</div>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[10.5px]">
                        {Object.entries(d.capabilities).map(([cap, st]) => (
                          <span
                            key={cap}
                            title={st.reason ?? ''}
                            className={`rounded border px-1.5 py-0.5 ${
                              st.supported
                                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                                : 'border-slate-800 bg-slate-900 text-slate-500'
                            }`}
                          >
                            {cap}: {st.supported ? 'YES' : 'NO'}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Host Apple Toolchain Readiness */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
              <h2 className="text-sm font-bold text-slate-100">Apple Workstation Toolchain</h2>
              <div className="space-y-1.5 font-mono text-[11px]">
                {[
                  ['idevice_id (Discovery)', capabilities?.ios.ideviceIdAvailable],
                  ['ideviceinfo (Metadata)', capabilities?.ios.ideviceInfoAvailable],
                  ['idevicepair (Trust)', capabilities?.ios.idevicePairAvailable],
                  ['idevicescreenshot (DDI)', capabilities?.ios.ideviceScreenshotAvailable],
                  ['idevicesyslog (Logs)', capabilities?.ios.ideviceSyslogAvailable],
                  ['idevicecrashreport', capabilities?.ios.ideviceCrashReportAvailable],
                  ['xcrun devicectl (Xcode)', capabilities?.ios.devicectlAvailable],
                  ['xcrun simctl (Simulator)', capabilities?.ios.simctlAvailable],
                  ['Appium CLI', capabilities?.ios.appiumAvailable]
                ].map(([label, ok]) => (
                  <div key={String(label)} className="flex items-center justify-between border-b border-slate-800/70 py-1">
                    <span className="text-slate-300">{label}</span>
                    <span className={ok ? 'text-emerald-400' : 'text-amber-300'}>{ok ? 'Detected' : 'Missing'}</span>
                  </div>
                ))}
              </div>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                {capabilities?.ios.limitationsSummary}
              </div>
            </div>
          </div>

          {/* Screen Visualization & Screenshot Panel */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-100">iPhone Screen Visualization (Separated from Live Mirroring)</h2>
                <p className="text-[11px] text-slate-400">
                  Method: <strong className="text-slate-200">{screenStatus?.screenshotMethod ?? 'unavailable'}</strong> · Live Headless USB Mirroring: <strong className="text-amber-300">Not supported publicly</strong>
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => void handleScreenshot()}
                  disabled={!iosDevice}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-3 py-1.5 font-semibold text-white disabled:opacity-40"
                >
                  <Camera className="h-3.5 w-3.5" /> Capture Screenshot
                </button>
                <button
                  onClick={async () => {
                    if (!iosDevice) return;
                    const res = await getAutolabApi().saveIosScreenshotAs(iosDevice.id);
                    setBanner(res.message);
                  }}
                  disabled={!iosDevice}
                  className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-slate-200 disabled:opacity-40"
                >
                  Save As...
                </button>
              </div>
            </div>

            {screenStatus && (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px] text-slate-300">
                {screenStatus.reason}
              </div>
            )}
            {shot && (
              <div className="flex justify-center rounded-lg border border-slate-800 bg-black p-3">
                <img src={shot.dataUrl} alt="iPhone screenshot" className="max-h-96 rounded object-contain" />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: CARPLAY STATE MONITOR */}
      {subTab === 'carplay' && (
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1fr_1.3fr]">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3 overflow-y-auto text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-100">CarPlay Session State Machine</h2>
              <button
                onClick={async () => {
                  const s = await getAutolabApi().resetCarPlayState();
                  setCarplayState(s);
                }}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px]"
              >
                Reset
              </button>
            </div>

            <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-bold text-cyan-300">{carplayState?.state ?? 'DISCONNECTED'}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-amber-200">
                  {carplayState?.evidenceMode ?? 'inferred'} · {carplayState?.confidence ?? 'low'}
                </span>
              </div>
              <div className="text-slate-300">{carplayState?.reason}</div>
              <div className="font-mono text-[10.5px] text-slate-500">
                Transport: {carplayState?.transport ?? 'unknown'} · Method: {carplayState?.detectionMethod ?? '—'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {CARPLAY_STATES.map((st) => (
                <div
                  key={st}
                  className={`rounded border px-2 py-1 text-center font-mono text-[10px] ${
                    carplayState?.state === st
                      ? 'border-cyan-400 bg-cyan-500/20 font-bold text-cyan-200'
                      : 'border-slate-800 bg-slate-950 text-slate-500'
                  }`}
                >
                  {st}
                </div>
              ))}
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="font-semibold text-slate-200">Manual Engineer Confirmation (when OEM protocol is opaque)</div>
              <div className="flex gap-1.5">
                <select
                  value={manualState}
                  onChange={(e) => setManualState(e.target.value as CarPlayConnectionState)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                >
                  {CARPLAY_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <input
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Observation note..."
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                />
                <button
                  onClick={async () => {
                    const next = await getAutolabApi().setCarPlayManualHint(manualState, manualNote);
                    setCarplayState(next);
                    setManualNote('');
                  }}
                  className="rounded bg-blue-600 px-3 py-1 font-semibold text-white"
                >
                  Confirm
                </button>
              </div>
            </div>
          </div>

          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">
              Observed &amp; Inferred CarPlay Lifecycle Signals ({carplayState?.recentSignals.length ?? 0})
            </h3>
            <div className="flex-1 overflow-y-auto space-y-2 text-xs">
              {(carplayState?.recentSignals ?? []).length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  No CarPlay lifecycle signals detected yet. Start HU Logcat (or iPhone syslog) to correlate signals.
                </div>
              ) : (
                carplayState?.recentSignals.map((sig) => (
                  <div key={sig.id} className="rounded-lg border border-slate-800 bg-slate-950 p-2.5">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="font-bold text-cyan-300">
                        {sig.fromState} → {sig.toState}
                      </span>
                      <span className="text-slate-500">{sig.timestamp.slice(11, 23)}</span>
                    </div>
                    <div className="mt-1 text-slate-200">{sig.description}</div>
                    <div className="mt-1 font-mono text-[10px] text-slate-400">
                      Source: {sig.sourceDeviceId} · {sig.evidenceMode} ({sig.confidence}) · {sig.detectionMethod}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: CARPLAY TEST SCENARIOS */}
      {subTab === 'scenarios' && (
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1.2fr_1fr]">
          <div className="overflow-y-auto space-y-3">
            {scenarios.map((sc) => (
              <div key={sc.id} className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-100">{sc.title}</h3>
                  <button
                    onClick={async () => {
                      const res = await getAutolabApi().runCarPlayScenario(sc.id, androidDevice?.id, iosDevice?.id);
                      setScenarioResult(res);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                  >
                    <Play className="h-3.5 w-3.5" /> Run Scenario
                  </button>
                </div>
                <p className="text-slate-300">{sc.description}</p>
                <div className="text-[11px] text-slate-400">
                  Prerequisites: {sc.prerequisites.join(' · ')}
                </div>
              </div>
            ))}
          </div>

          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 mb-2">Scenario Execution Result</h3>
            {scenarioResult ? (
              <div className="flex-1 overflow-y-auto space-y-3">
                <div className="rounded-lg border border-slate-800 bg-slate-900 p-3">
                  <div className="font-bold text-slate-100">{scenarioResult.title}</div>
                  <div className="mt-1 text-slate-300">{scenarioResult.summary}</div>
                  <div className="mt-1 font-mono text-[10.5px] text-slate-400">
                    Status: {scenarioResult.status} · CarPlay: {scenarioResult.carplayStateAtEnd}
                    {scenarioResult.sessionId ? ` · Session: ${scenarioResult.sessionId}` : ''}
                  </div>
                </div>
                <div className="space-y-2">
                  {scenarioResult.steps.map((st) => (
                    <div key={st.stepNumber} className="rounded-lg border border-slate-800 bg-slate-900/50 p-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-100">
                          {st.stepNumber}. {st.title}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] uppercase font-semibold ${
                            st.status === 'passed'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : st.status === 'pending-manual'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {st.status}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-400">{st.detail}</p>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="m-auto text-center text-slate-500">
                Execute Scenarios A–D to check host readiness, start diagnostic monitoring, and record CarPlay steps.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: IOS AUTOMATION FOUNDATION (XCUITEST / WDA) */}
      {subTab === 'automation' && (
        <div className="flex-1 overflow-y-auto space-y-4 text-xs">
          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{autoStatus?.unsupportedNotice}</span>
          </div>

          <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-800 bg-slate-900/70 p-4 md:grid-cols-3">
            <label className="space-y-1">
              <span className="text-slate-300">WebDriverAgent Endpoint</span>
              <input
                value={wdaUrl}
                onChange={(e) => setWdaUrl(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
              />
              <span className={autoStatus?.wdaReachable ? 'text-emerald-400' : 'text-slate-500'}>
                {autoStatus?.wdaReachable ? 'Reachable' : 'Not running / unreachable'}
              </span>
            </label>
            <label className="space-y-1">
              <span className="text-slate-300">Appium XCUITest Endpoint</span>
              <input
                value={appiumUrl}
                onChange={(e) => setAppiumUrl(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono"
              />
              <span className={autoStatus?.appiumReachable ? 'text-emerald-400' : 'text-slate-500'}>
                {autoStatus?.appiumReachable ? 'Reachable' : 'Not running / unreachable'}
              </span>
            </label>
            <div className="flex items-end">
              <button
                onClick={async () => {
                  const st = await getAutolabApi().configureIosAutomationEndpoints(wdaUrl, appiumUrl);
                  setAutoStatus(st);
                  setBanner('Updated WDA/Appium endpoints & probed connectivity.');
                }}
                className="rounded-lg bg-blue-600 px-4 py-1.5 font-semibold text-white hover:bg-blue-500"
              >
                Save &amp; Probe Endpoints
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="font-bold text-slate-200">Automation Scope Separation:</span>
              {([
                ['iphone-ui', '1. Normal iPhone UI (XCUITest/WDA)'],
                ['carplay-ui', '2. CarPlay Display UI (Unsupported)'],
                ['hu-carplay-display', '3. Android HU CarPlay View (ADB Workspace)']
              ] as const).map(([sc, lbl]) => (
                <label key={sc} className="inline-flex items-center gap-1.5">
                  <input type="radio" checked={autoScope === sc} onChange={() => setAutoScope(sc)} />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex gap-1.5">
                <input
                  value={bundleId}
                  onChange={(e) => setBundleId(e.target.value)}
                  placeholder="Bundle ID"
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
                <button
                  onClick={async () => {
                    const r = await getAutolabApi().executeIosAutomationAction({
                      scope: autoScope,
                      action: 'launchApp',
                      deviceId: iosDevice?.id ?? 'ios:none',
                      bundleId
                    });
                    setAutoResult(r);
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1 hover:bg-slate-700"
                >
                  Launch App
                </button>
              </div>

              <div className="flex gap-1.5">
                <input
                  value={elementQuery}
                  onChange={(e) => setElementQuery(e.target.value)}
                  placeholder="Element name / text"
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
                <button
                  onClick={async () => {
                    const r = await getAutolabApi().executeIosAutomationAction({
                      scope: autoScope,
                      action: 'waitForElement',
                      deviceId: iosDevice?.id ?? 'ios:none',
                      using: 'name',
                      value: elementQuery
                    });
                    setAutoResult(r);
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1 hover:bg-slate-700"
                >
                  Wait UI
                </button>
              </div>

              <div className="flex gap-1.5">
                <input
                  type="number"
                  value={tapCoords.x}
                  onChange={(e) => setTapCoords((p) => ({ ...p, x: Number(e.target.value) }))}
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
                <input
                  type="number"
                  value={tapCoords.y}
                  onChange={(e) => setTapCoords((p) => ({ ...p, y: Number(e.target.value) }))}
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
                <button
                  onClick={async () => {
                    const r = await getAutolabApi().executeIosAutomationAction({
                      scope: autoScope,
                      action: 'tap',
                      deviceId: iosDevice?.id ?? 'ios:none',
                      x: tapCoords.x,
                      y: tapCoords.y
                    });
                    setAutoResult(r);
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1 hover:bg-slate-700"
                >
                  Tap
                </button>
              </div>

              <div className="flex gap-1.5">
                <input
                  value={autoText}
                  onChange={(e) => setAutoText(e.target.value)}
                  placeholder="Text input..."
                  className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1"
                />
                <button
                  onClick={async () => {
                    const r = await getAutolabApi().executeIosAutomationAction({
                      scope: autoScope,
                      action: 'inputText',
                      deviceId: iosDevice?.id ?? 'ios:none',
                      text: autoText
                    });
                    setAutoResult(r);
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1 hover:bg-slate-700"
                >
                  Type
                </button>
              </div>
            </div>

            {autoResult && (
              <div
                className={`rounded-lg border p-3 ${
                  autoResult.ok
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                    : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {autoResult.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                  <span>
                    [{autoResult.scope}] {autoResult.action}: {autoResult.message}
                  </span>
                </div>
                {autoResult.manualInstructions && (
                  <div className="mt-1 text-[11px] text-slate-200">
                    Manual Intervention: {autoResult.manualInstructions}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: IPHONE SYSLOG & CRASH REPORTS */}
      {subTab === 'diagnostics' && (
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-3 lg:grid-cols-[1.4fr_1fr]">
          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" />
                <span className="font-bold text-slate-100">iOS Syslog ({syslogs.length})</span>
              </div>
              <div className="flex gap-1.5">
                <button
                  onClick={async () => {
                    if (!iosDevice) return;
                    const res = syslogActive
                      ? await getAutolabApi().stopIosSyslog(iosDevice.id)
                      : await getAutolabApi().startIosSyslog(iosDevice.id);
                    setBanner(res.message);
                  }}
                  disabled={!iosDevice || !iosDevice.paired}
                  className={`rounded px-2.5 py-1 font-semibold text-white disabled:opacity-40 ${
                    syslogActive ? 'bg-rose-600' : 'bg-emerald-600'
                  }`}
                >
                  {syslogActive ? 'Stop Syslog' : 'Start idevicesyslog'}
                </button>
                <button
                  onClick={() => setSyslogs([])}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800 px-2 py-1"
                >
                  <Trash2 className="h-3 w-3" /> Clear
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto pt-2 font-mono text-[11px] space-y-1">
              {syslogs.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  Connect and trust an iPhone with `idevicesyslog` available to stream iOS syslog (streams also feed Phase 3 Diagnostic Timeline when recording).
                </div>
              ) : (
                syslogs.slice(-400).map((l) => (
                  <div key={l.id} className="text-slate-300">
                    <span className="text-slate-500">{l.timestamp}</span>{' '}
                    <span className="text-emerald-400">[{l.deviceId}]</span>{' '}
                    <span className="text-cyan-300">{l.tag}</span>: {l.message}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-col rounded-xl border border-slate-800 bg-slate-900/60 p-3 text-xs">
            <div className="flex items-center justify-between pb-2 border-b border-slate-800">
              <span className="font-bold text-slate-100">iOS Crash Reports ({crashReports.length})</span>
              <button
                onClick={async () => {
                  if (!iosDevice) return;
                  const res = await getAutolabApi().pullIosCrashReports(iosDevice.id);
                  setBanner(res.message);
                  setCrashReports(res.reports);
                }}
                disabled={!iosDevice || !iosDevice.paired}
                className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 font-semibold text-white disabled:opacity-40"
              >
                <Unlink className="h-3 w-3" /> Pull Crashes
              </button>
            </div>
            <div className="flex-1 overflow-y-auto pt-2 space-y-2">
              {crashReports.length === 0 ? (
                <div className="py-10 text-center text-slate-500">
                  No iOS crash reports pulled yet (requires `idevicecrashreport` and a trusted iPhone).
                </div>
              ) : (
                crashReports.map((r) => (
                  <div key={r.id} className="rounded border border-slate-800 bg-slate-950 p-2">
                    <div className="font-bold text-rose-300">{r.processName}</div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {r.fileName} · {Math.round(r.sizeBytes / 1024)} KB
                    </div>
                    <pre className="mt-1 max-h-28 overflow-hidden text-[10px] text-slate-300 whitespace-pre-wrap">
                      {r.preview}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
