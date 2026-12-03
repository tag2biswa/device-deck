import type { ScrcpyStatusInfo } from '../../../shared/types/device';
import { findExecutable } from '../adb/adbLocator';
import { runBinary } from '../adb/processRunner';

export class ScrcpyService {
  async detectScrcpy(): Promise<ScrcpyStatusInfo> {
    const bin = findExecutable('scrcpy');
    if (!bin) {
      return {
        available: false,
        executablePath: null,
        version: null,
        reason: 'scrcpy binary not found in PATH. Install with `brew install scrcpy` for live Android HU mirroring.'
      };
    }

    try {
      const { stdout } = await runBinary(bin, ['--version'], { timeoutMs: 4000 });
      const firstLine = stdout.split(/\r?\n/).find((l) => l.trim().length > 0) ?? 'installed';
      return {
        available: true,
        executablePath: bin,
        version: firstLine.trim()
      };
    } catch (err) {
      return {
        available: false,
        executablePath: bin,
        version: null,
        reason: err instanceof Error ? err.message : 'Failed to inspect scrcpy version'
      };
    }
  }
}
