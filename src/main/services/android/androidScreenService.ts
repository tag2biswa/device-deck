import fs from 'node:fs';
import path from 'node:path';
import type { ActionResult, AndroidInputPayload, ScrcpyMirrorOptions, ScreenCaptureResult } from '../../../shared/types/device';
import type { AndroidDeviceService } from './androidDeviceService';
import type { ScrcpyService } from '../scrcpy/scrcpyService';

export class AndroidScreenService {
  private readonly android: AndroidDeviceService;
  private readonly scrcpy: ScrcpyService;

  constructor(android: AndroidDeviceService, scrcpy: ScrcpyService) {
    this.android = android;
    this.scrcpy = scrcpy;
  }

  async capturePng(serial: string): Promise<ScreenCaptureResult> {
    const buf = await this.android.capturePngBuffer(serial);
    return {
      deviceId: `android:${serial}`,
      mimeType: 'image/png',
      dataUrl: `data:image/png;base64,${buf.toString('base64')}`,
      capturedAt: new Date().toISOString(),
      byteLength: buf.length
    };
  }

  async saveScreenshotWithDialog(serial: string): Promise<ActionResult> {
    const buf = await this.android.capturePngBuffer(serial);
    const { BrowserWindow, dialog } = await import('electron');
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const safeSerial = serial.replace(/[^a-zA-Z0-9_-]/g, '_');
    const result = await dialog.showSaveDialog(win, {
      defaultPath: `autolab-${safeSerial}-${Date.now()}.png`,
      filters: [{ name: 'PNG Image', extensions: ['png'] }]
    });

    if (result.canceled || !result.filePath) {
      return { ok: false, message: 'Screenshot save cancelled.' };
    }
    fs.writeFileSync(result.filePath, buf);
    return {
      ok: true,
      message: `Saved screenshot (${Math.round(buf.length / 1024)} KB) to ${path.basename(result.filePath)}`,
      outputPath: result.filePath
    };
  }

  startMirror(serial: string, options?: ScrcpyMirrorOptions): Promise<ActionResult> {
    return this.scrcpy.startMirror(serial, options);
  }

  stopMirror(serial: string): Promise<ActionResult> {
    return this.scrcpy.stopMirror(serial);
  }

  async startRecordingWithDialog(serial: string, options?: ScrcpyMirrorOptions): Promise<ActionResult> {
    const { BrowserWindow, dialog } = await import('electron');
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const result = await dialog.showSaveDialog(win, {
      defaultPath: this.scrcpy.getDefaultRecordingPath(serial),
      filters: [{ name: 'MP4 Video', extensions: ['mp4'] }]
    });

    if (result.canceled || !result.filePath) {
      return { ok: false, message: 'Screen recording cancelled.' };
    }
    return this.scrcpy.startRecording(serial, result.filePath, options);
  }

  stopRecording(serial: string): Promise<ActionResult> {
    return this.scrcpy.stopRecording(serial);
  }

  sendInput(serial: string, payload: AndroidInputPayload): Promise<ActionResult> {
    return this.android.sendInput(serial, payload);
  }
}
