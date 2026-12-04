import type { AndroidDiagnosticsSnapshot } from '../../../shared/types/device';
import {
  parseBatteryDumpsys,
  parseForegroundActivity,
  parseMeminfoMb,
  parseWmSizeOutput
} from '../adb/adbParsers';
import type { AdbService } from '../adb/adbService';

export class AndroidDiagnosticsService {
  private readonly adb: AdbService;

  constructor(adb: AdbService) {
    this.adb = adb;
  }

  private async safeShell(serial: string, args: string[]): Promise<string> {
    try {
      return (await this.adb.runShellArgs(serial, args, 6000)).trim();
    } catch {
      return '';
    }
  }

  async getDiagnostics(serial: string): Promise<AndroidDiagnosticsSnapshot> {
    const [
      batteryRaw,
      dfRaw,
      memRaw,
      cpuInfoRaw,
      nprocRaw,
      abiRaw,
      wmRaw,
      activitiesRaw,
      releaseRaw,
      fpRaw,
      uptimeRaw
    ] = await Promise.all([
      this.safeShell(serial, ['dumpsys', 'battery']),
      this.safeShell(serial, ['df', '-h', '/data']),
      this.safeShell(serial, ['cat', '/proc/meminfo']),
      this.safeShell(serial, ['cat', '/proc/cpuinfo']),
      this.safeShell(serial, ['nproc']),
      this.safeShell(serial, ['getprop', 'ro.product.cpu.abi']),
      this.safeShell(serial, ['wm', 'size']),
      this.safeShell(serial, ['dumpsys', 'activity', 'activities']),
      this.safeShell(serial, ['getprop', 'ro.build.version.release']),
      this.safeShell(serial, ['getprop', 'ro.build.fingerprint']),
      this.safeShell(serial, ['cat', '/proc/uptime'])
    ]);

    const battery = parseBatteryDumpsys(batteryRaw);
    const mem = parseMeminfoMb(memRaw);

    let storageSummary: string | null = null;
    const dfLines = dfRaw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (dfLines.length >= 2) {
      const cols = dfLines[1].trim().split(/\s+/);
      if (cols.length >= 4) {
        storageSummary = `${cols[3]} free of ${cols[1]} (${cols[4] ?? ''})`.trim();
      }
    }

    let cpuInfo: string | null = null;
    const hwMatch = cpuInfoRaw.match(/Hardware\s*:\s*([^\r\n]+)/i) ?? cpuInfoRaw.match(/Processor\s*:\s*([^\r\n]+)/i);
    const cores = nprocRaw ? `${nprocRaw} cores` : '';
    const cpuParts = [abiRaw, cores, hwMatch ? hwMatch[1].trim() : ''].filter(Boolean);
    if (cpuParts.length > 0) cpuInfo = cpuParts.join(' · ');

    let uptime: string | null = null;
    const upSecsMatch = uptimeRaw.match(/^(\d+(?:\.\d+)?)/);
    if (upSecsMatch) {
      const totalSec = Math.floor(Number(upSecsMatch[1]));
      const hrs = Math.floor(totalSec / 3600);
      const mins = Math.floor((totalSec % 3600) / 60);
      uptime = `${hrs}h ${mins}m`;
    }

    return {
      deviceId: `android:${serial}`,
      capturedAt: new Date().toISOString(),
      batteryLevel: battery.level,
      chargingState: battery.chargingState,
      storageSummary,
      memoryTotalMb: mem.totalMb,
      memoryAvailableMb: mem.availableMb,
      cpuInfo,
      resolution: parseWmSizeOutput(wmRaw) ?? null,
      foregroundApp: parseForegroundActivity(activitiesRaw),
      androidVersion: releaseRaw ? `Android ${releaseRaw}` : null,
      buildFingerprint: fpRaw || null,
      uptime
    };
  }
}
