import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ActionResult, ScreenCaptureResult } from '../../../shared/types/device';
import type { IosScreenVisualizationStatus } from '../../../shared/types/iosCarplay';
import { runBinary } from '../adb/processRunner';
import { inspectIosToolchain } from './iosToolLocator';

export class IOSScreenService {
  private wdaEndpoint = 'http://127.0.0.1:8100';

  setWdaEndpoint(url: string): void {
    if (url.trim()) this.wdaEndpoint = url.trim().replace(/\/+$/, '');
  }

  async isWdaReachable(): Promise<boolean> {
    try {
      const res = await fetch(`${this.wdaEndpoint}/status`, { signal: AbortSignal.timeout(1200) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async getVisualizationStatus(deviceId: string, paired: boolean, connectionType?: string): Promise<IosScreenVisualizationStatus> {
    const [{ status }, wdaOk] = await Promise.all([inspectIosToolchain(), this.isWdaReachable()]);

    if (wdaOk) {
      return {
        deviceId,
        screenshotMethod: 'wda',
        liveMirrorMethod: 'unsupported',
        screenshotSupported: true,
        recordingSupported: false,
        reason: 'WebDriverAgent reachable: on-demand screenshot capture enabled via /screenshot. Headless USB video mirroring remains unsupported.'
      };
    }

    if (connectionType === 'simulator' && status.simctlAvailable) {
      return {
        deviceId,
        screenshotMethod: 'simctl',
        liveMirrorMethod: 'unsupported',
        screenshotSupported: true,
        recordingSupported: false,
        reason: 'Xcode Simulator detected: static screenshot capture available via `xcrun simctl io screenshot`.'
      };
    }

    if (status.ideviceScreenshotAvailable && paired) {
      return {
        deviceId,
        screenshotMethod: 'idevicescreenshot',
        liveMirrorMethod: 'unsupported',
        screenshotSupported: true,
        recordingSupported: false,
        reason: 'idevicescreenshot available (requires matching Developer Disk Image mounted on the connected iPhone).'
      };
    }

    return {
      deviceId,
      screenshotMethod: 'unavailable',
      liveMirrorMethod: 'unsupported',
      screenshotSupported: false,
      recordingSupported: false,
      reason: !paired
        ? 'iPhone must be trusted/paired first, and either WebDriverAgent running or `idevicescreenshot` + Developer Disk Image mounted.'
        : 'No supported iOS screenshot mechanism detected on host (install `libimobiledevice` with DDI or connect WebDriverAgent).'
    };
  }

  async captureScreenshot(udid: string): Promise<ScreenCaptureResult> {
    const deviceId = `ios:${udid}`;

    // 1. Try WebDriverAgent if running
    if (await this.isWdaReachable()) {
      const res = await fetch(`${this.wdaEndpoint}/screenshot`, { signal: AbortSignal.timeout(4000) });
      if (res.ok) {
        const json = (await res.json()) as { value?: string };
        if (json.value) {
          const buf = Buffer.from(json.value, 'base64');
          return {
            deviceId,
            mimeType: 'image/png',
            dataUrl: `data:image/png;base64,${json.value}`,
            capturedAt: new Date().toISOString(),
            byteLength: buf.length
          };
        }
      }
    }

    // 2. Try idevicescreenshot (requires DDI mounted on device)
    const { tools } = await inspectIosToolchain();
    if (!tools.ideviceScreenshot) {
      throw new Error(
        'Cannot capture iPhone screenshot: WebDriverAgent is not reachable and `idevicescreenshot` is not installed.'
      );
    }

    const tmpFile = path.join(os.tmpdir(), `autolab-ios-${Date.now()}.png`);
    try {
      await runBinary(tools.ideviceScreenshot, ['-u', udid, tmpFile], { timeoutMs: 10000 });
      const buf = fs.readFileSync(tmpFile);
      return {
        deviceId,
        mimeType: 'image/png',
        dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
        capturedAt: new Date().toISOString(),
        byteLength: buf.length
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'idevicescreenshot failed';
      throw new Error(
        `iOS screenshot unavailable (${msg}). Ensure device is unlocked, trusted, and Developer Disk Image is mounted.`,
        { cause: err }
      );
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  }

  async saveScreenshotWithDialog(udid: string): Promise<ActionResult> {
    const shot = await this.captureScreenshot(udid);
    const { BrowserWindow, dialog } = await import('electron');
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const safeUdid = udid.replace(/[^a-zA-Z0-9_-]/g, '_');
    const picked = await dialog.showSaveDialog(win, {
      defaultPath: `autolab-ios-${safeUdid}-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    });
    if (picked.canceled || !picked.filePath) {
      return { ok: false, message: 'Screenshot save cancelled.' };
    }
    const base64 = shot.dataUrl.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(picked.filePath, Buffer.from(base64, 'base64'));
    return {
      ok: true,
      message: `Saved iPhone screenshot (${Math.round(shot.byteLength / 1024)} KB) to ${path.basename(picked.filePath)}`,
      outputPath: picked.filePath
    };
  }
}
