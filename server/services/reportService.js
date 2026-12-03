import fs from 'node:fs';
import path from 'node:path';

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function imgToDataUri(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const buf = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const mime = ext === '.svg' ? 'image/svg+xml' : 'image/png';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

export class ReportService {
  constructor(artifactsRoot) {
    this.artifactsRoot = artifactsRoot;
    fs.mkdirSync(this.artifactsRoot, { recursive: true });
  }

  getRunDir(runId) {
    const dir = path.join(this.artifactsRoot, runId);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  saveArtifactBuffer(runId, filename, buffer) {
    const dir = this.getRunDir(runId);
    const safeName = path.basename(filename);
    const full = path.join(dir, safeName);
    fs.writeFileSync(full, buffer);
    return full;
  }

  generateReports(runDetail, logs = []) {
    const dir = this.getRunDir(runDetail.id);
    const jsonPath = path.join(dir, 'report.json');
    const htmlPath = path.join(dir, 'report.html');

    const payload = {
      generatedAt: new Date().toISOString(),
      run: runDetail,
      correlatedLogs: logs
    };
    fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf8');

    const statusColor = runDetail.status === 'passed' ? '#22c55e' : runDetail.status === 'failed' ? '#ef4444' : '#f59e0b';

    const stepsHtml = (runDetail.steps || [])
      .map((step) => {
        const badgeColor = step.status === 'passed' ? '#16a34a' : step.status === 'failed' ? '#dc2626' : '#d97706';
        const androidUri = imgToDataUri(step.screenshotAndroid);
        const iosUri = imgToDataUri(step.screenshotIos);
        return `
          <div class="step-card">
            <div class="step-head">
              <div>
                <span class="step-num">#${step.stepIndex + 1}</span>
                <strong>${escHtml(step.title)}</strong>
                <span class="pill">${escHtml(step.target)} · ${escHtml(step.action)}</span>
              </div>
              <div style="display:flex;gap:10px;align-items:center">
                <span class="muted">${step.durationMs || 0} ms</span>
                <span class="status" style="background:${badgeColor}">${escHtml(step.status.toUpperCase())}</span>
              </div>
            </div>
            ${step.error ? `<div class="err-box">${escHtml(step.error)}</div>` : ''}
            ${step.output ? `<pre class="code">${escHtml(JSON.stringify(step.output, null, 2))}</pre>` : ''}
            ${
              androidUri || iosUri
                ? `<div class="shots">
                    ${androidUri ? `<div><div class="muted">Android HU</div><img src="${androidUri}" /></div>` : ''}
                    ${iosUri ? `<div><div class="muted">iPhone</div><img src="${iosUri}" /></div>` : ''}
                  </div>`
                : ''
            }
          </div>
        `;
      })
      .join('\n');

    const logsHtml = logs
      .slice(0, 300)
      .map(
        (l) =>
          `<div class="log-line"><span>${escHtml(l.timestamp)}</span> <b>[${escHtml(l.source || l.tag || 'log')}]</b> ${escHtml(l.message || l.raw)}</div>`
      )
      .join('\n');

    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>AutoLab Report — ${escHtml(runDetail.workflowName)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Inter', sans-serif; background:#0b0e14; color:#e5e7eb; margin:0; padding:28px; }
  .wrap { max-width:1120px; margin:0 auto; }
  .header { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:1px solid #263044; padding-bottom:16px; margin-bottom:20px; }
  .status { color:#fff; padding:4px 10px; border-radius:99px; font-size:12px; font-weight:700; }
  .grid { display:grid; grid-template-columns:1fr 1fr; gap:14px; margin-bottom:20px; }
  .card { background:#121722; border:1px solid #263044; border-radius:10px; padding:14px; }
  .step-card { background:#121722; border:1px solid #263044; border-radius:10px; padding:14px; margin-bottom:12px; }
  .step-head { display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; }
  .step-num { color:#38bdf8; font-family:monospace; margin-right:6px; }
  .pill { background:#1e293b; color:#94a3b8; font-size:11px; padding:2px 8px; border-radius:99px; margin-left:8px; }
  .muted { color:#94a3b8; font-size:12px; }
  .code { background:#080b10; border:1px solid #1f2937; padding:10px; border-radius:8px; font-size:11.5px; overflow:auto; max-height:220px; }
  .err-box { margin-top:8px; padding:8px 10px; background:rgba(239,68,68,.15); border:1px solid #ef4444; border-radius:8px; color:#fecaca; }
  .shots { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-top:10px; }
  .shots img { max-width:100%; max-height:360px; border-radius:8px; border:1px solid #334155; background:#000; }
  .log-box { background:#080b10; border:1px solid #263044; border-radius:10px; padding:12px; font-family:monospace; font-size:11.5px; max-height:360px; overflow:auto; }
  .log-line { padding:2px 0; border-bottom:1px solid rgba(255,255,255,.04); }
</style>
</head>
<body>
<div class="wrap">
  <div class="header">
    <div>
      <h1 style="margin:0 0 6px">${escHtml(runDetail.workflowName)}</h1>
      <div class="muted">Execution ID: <code>${escHtml(runDetail.id)}</code> · Started: ${escHtml(runDetail.startedAt)} · Duration: ${runDetail.durationMs || 0} ms</div>
    </div>
    <span class="status" style="background:${statusColor}">${escHtml(runDetail.status.toUpperCase())}</span>
  </div>

  <div class="grid">
    <div class="card">
      <h3 style="margin-top:0">Android Head Unit</h3>
      <div class="muted">${runDetail.androidDevice ? `${escHtml(runDetail.androidDevice.name)} (${escHtml(runDetail.androidDevice.serial)}) · ${escHtml(runDetail.androidDevice.osVersion || '')}` : 'Not attached'}</div>
    </div>
    <div class="card">
      <h3 style="margin-top:0">iPhone / CarPlay</h3>
      <div class="muted">${runDetail.iosDevice ? `${escHtml(runDetail.iosDevice.name)} (${escHtml(runDetail.iosDevice.udid || runDetail.iosDevice.serial)}) · ${escHtml(runDetail.iosDevice.osVersion || '')}` : 'Not attached'}</div>
    </div>
  </div>

  <h2>Step Execution Timeline</h2>
  ${stepsHtml}

  <h2>Correlated Diagnostic Events & Logs (${logs.length})</h2>
  <div class="log-box">${logsHtml || '<div class="muted">No diagnostic events captured during this window.</div>'}</div>
</div>
</body>
</html>`;

    fs.writeFileSync(htmlPath, html, 'utf8');
    return { jsonPath, htmlPath };
  }
}
