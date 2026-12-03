import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  DeviceLifecycleEvent,
  DiagnosticLogEntry,
  EnvironmentCapabilities,
  ManagedDevice
} from '../../shared/types/device';
import { getAutolabApi, hasAutolabBridge } from '../services/autolabClient';

export function useAutolab() {
  const bridgeReady = hasAutolabBridge();
  const [devices, setDevices] = useState<ManagedDevice[]>([]);
  const [capabilities, setCapabilities] = useState<EnvironmentCapabilities | null>(null);
  const [events, setEvents] = useState<DeviceLifecycleEvent[]>([]);
  const [logs, setLogs] = useState<DiagnosticLogEntry[]>([]);
  const [selectedAndroidId, setSelectedAndroidId] = useState<string | null>(null);
  const [selectedIosId, setSelectedIosId] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(bridgeReady);
  const [error, setError] = useState<string | null>(
    bridgeReady ? null : 'Electron IPC bridge not detected. Launch AutoLab Workbench via Electron.'
  );

  const syncSelection = useCallback((list: ManagedDevice[]) => {
    const androids = list.filter((d) => d.platform === 'android');
    const ioss = list.filter((d) => d.platform === 'ios');

    setSelectedAndroidId((prev) => {
      if (prev && androids.some((d) => d.id === prev)) return prev;
      return androids.find((d) => d.connectionState === 'online')?.id ?? androids[0]?.id ?? null;
    });

    setSelectedIosId((prev) => {
      if (prev && ioss.some((d) => d.id === prev)) return prev;
      return ioss.find((d) => d.connectionState === 'online')?.id ?? ioss[0]?.id ?? null;
    });
  }, []);

  const refreshAll = useCallback(async () => {
    if (!hasAutolabBridge()) return;

    const api = getAutolabApi();
    try {
      const [caps, devList, evList, logList] = await Promise.all([
        api.getCapabilities(),
        api.refreshDevices(),
        api.getRecentEvents(),
        api.getRecentLogs()
      ]);
      setCapabilities(caps);
      setDevices(devList);
      syncSelection(devList);
      setEvents(evList);
      setLogs(logList);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to communicate with main process');
    } finally {
      setLoading(false);
    }
  }, [syncSelection]);

  useEffect(() => {
    if (!hasAutolabBridge()) return;

    const api = getAutolabApi();
    let cancelled = false;

    Promise.all([
      api.getCapabilities(),
      api.refreshDevices(),
      api.getRecentEvents(),
      api.getRecentLogs()
    ])
      .then(([caps, devList, evList, logList]) => {
        if (cancelled) return;
        setCapabilities(caps);
        setDevices(devList);
        syncSelection(devList);
        setEvents(evList);
        setLogs(logList);
        setError(null);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to communicate with main process');
        setLoading(false);
      });

    const unsubDevices = api.onDevicesUpdated((nextDevices) => {
      setDevices(nextDevices);
      syncSelection(nextDevices);
    });
    const unsubEvents = api.onDeviceEvent((ev) => {
      setEvents((prev) => [ev, ...prev].slice(0, 100));
    });
    const unsubLogs = api.onLogEntry((entry) => {
      setLogs((prev) => [...prev, entry].slice(-500));
    });

    return () => {
      cancelled = true;
      unsubDevices();
      unsubEvents();
      unsubLogs();
    };
  }, [syncSelection]);

  const androidDevice = useMemo(
    () => devices.find((d) => d.id === selectedAndroidId) ?? null,
    [devices, selectedAndroidId]
  );
  const iosDevice = useMemo(
    () => devices.find((d) => d.id === selectedIosId) ?? null,
    [devices, selectedIosId]
  );

  return {
    devices,
    capabilities,
    events,
    logs,
    androidDevice,
    iosDevice,
    selectedAndroidId,
    selectedIosId,
    setSelectedAndroidId,
    setSelectedIosId,
    loading,
    error,
    refreshAll,
    clearLogs: async () => {
      if (!hasAutolabBridge()) return;
      await getAutolabApi().clearLogs();
      setLogs([]);
    }
  };
}
