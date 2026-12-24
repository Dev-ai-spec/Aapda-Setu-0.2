import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import PDFDocument from 'pdfkit';

export interface SituationReportPayload {
  generated_at: string;
  summary: {
    active_incidents: number;
    critical_incidents: number;
    total_affected: number;
    occupancy_pct: number;
    camp_occupancy: number;
    camp_capacity: number;
    deployed_teams: number;
    total_teams: number;
    low_stock_items: number;
    active_alerts: number;
  };
  disasters: Array<{
    title: string;
    state_name?: string;
    disaster_type: string;
    severity: string;
    status: string;
    affected_count: number;
  }>;
  camps: Array<{
    name: string;
    state_name?: string;
    current_occupancy: number;
    capacity: number;
    coordinator_name?: string;
    contact_phone?: string;
  }>;
  teams: Array<{
    battalion_code: string;
    base_city: string;
    state_name?: string;
    specialty: string;
    personnel_count: number;
    availability: string;
  }>;
  resources: Array<{
    item_name: string;
    depot_city: string;
    state_name?: string;
    quantity_available: number;
    reorder_threshold: number;
    unit: string;
  }>;
}

async function tryReportLabPdf(payload: SituationReportPayload): Promise<Buffer | null> {
  const scriptPath = path.resolve(process.cwd(), 'server', 'reportlab_situation_report.py');
  if (!fs.existsSync(scriptPath)) return null;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aapada-pdf-'));
  const inFile = path.join(tmpDir, 'input.json');
  const outFile = path.join(tmpDir, 'report.pdf');

  try {
    fs.writeFileSync(inFile, JSON.stringify(payload), 'utf8');
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn('python3', [scriptPath, inFile, outFile], {
        stdio: 'ignore',
        timeout: 8000,
      });
      child.on('error', () => resolve(false));
      child.on('exit', (code) => resolve(code === 0 && fs.existsSync(outFile)));
    });
    if (!ok) return null;
    return fs.readFileSync(outFile);
  } catch {
    return null;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

function drawTable(
  doc: PDFKit.PDFDocument,
  headers: string[],
  widths: number[],
  rows: string[][],
  headerBg: string,
  rightAlignCols: Set<number> = new Set()
) {
  const startX = doc.page.margins.left;
  const rowHeight = 18;
  const pageBottom = doc.page.height - doc.page.margins.bottom - 24;

  const drawHeader = (y: number) => {
    doc.save();
    doc.rect(startX, y, widths.reduce((a, b) => a + b, 0), rowHeight + 2).fill(headerBg);
    let x = startX;
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
    headers.forEach((h, i) => {
      doc.text(h, x + 5, y + 6, {
        width: widths[i] - 10,
        align: rightAlignCols.has(i) ? 'right' : 'left',
        lineBreak: false,
      });
      x += widths[i];
    });
    doc.restore();
    return y + rowHeight + 2;
  };

  let y = drawHeader(doc.y);

  rows.forEach((row, rIdx) => {
    if (y + rowHeight > pageBottom) {
      doc.addPage();
      y = drawHeader(doc.page.margins.top);
    }
    const bg = rIdx % 2 === 0 ? '#FFFFFF' : '#F4F6F8';
    const totalW = widths.reduce((a, b) => a + b, 0);
    doc.save();
    doc.rect(startX, y, totalW, rowHeight).fill(bg);
    doc.rect(startX, y, totalW, rowHeight).lineWidth(0.35).stroke('#CBD5E1');
    let x = startX;
    doc.fillColor('#0F172A').font('Helvetica').fontSize(7.2);
    row.forEach((cell, i) => {
      const isAlert = cell === 'REORDER' || cell === 'Critical';
      const isOk = cell === 'NOMINAL' || cell === 'Available';
      doc.fillColor(isAlert ? '#DC2626' : isOk ? '#0F766E' : '#0F172A');
      doc.text(cell, x + 5, y + 5, {
        width: widths[i] - 10,
        align: rightAlignCols.has(i) ? 'right' : 'left',
        lineBreak: false,
        ellipsis: true,
      });
      x += widths[i];
    });
    doc.restore();
    y += rowHeight;
  });

  doc.y = y + 10;
}

function buildPdfKitBuffer(payload: SituationReportPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 42,
      info: {
        Title: 'Aapada Setu Disaster Situation Report',
        Author: 'Aapada Setu Public Relief Platform',
        Subject: 'All-India Disaster Management & Relief Resource Report',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const contentW = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const startX = doc.page.margins.left;

    // Top teal-to-amber accent stripe
    doc.rect(startX, 32, contentW * 0.6, 4).fill('#0F766E');
    doc.rect(startX + contentW * 0.6, 32, contentW * 0.4, 4).fill('#F59E0B');

    // Header
    doc.y = 46;
    doc.fillColor('#0F172A').font('Helvetica-Bold').fontSize(20).text('Aapada Setu — Situation Report');
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(9)
      .text(`All-India Disaster Help & Relief Command Summary  •  Generated ${payload.generated_at}`);
    doc.moveDown(0.8);

    // Executive KPI strip
    const kpis = [
      { label: 'Active Incidents', val: String(payload.summary.active_incidents), color: '#0F172A' },
      { label: 'Critical Alerts', val: String(payload.summary.critical_incidents), color: '#DC2626' },
      { label: 'Total Affected', val: payload.summary.total_affected.toLocaleString('en-IN'), color: '#0F172A' },
      { label: 'Shelter Occupancy', val: `${payload.summary.occupancy_pct}%`, color: '#0F766E' },
      { label: 'NDRF Deployed', val: `${payload.summary.deployed_teams}/${payload.summary.total_teams}`, color: '#2563EB' },
      { label: 'Low-Stock Items', val: String(payload.summary.low_stock_items), color: '#D97706' },
    ];
    const kpiW = contentW / kpis.length;
    const kpiY = doc.y;
    kpis.forEach((k, i) => {
      const kx = startX + i * kpiW;
      doc.rect(kx, kpiY, kpiW - 4, 40).fillAndStroke('#F4F6F8', '#CBD5E1');
      doc.fillColor('#475569').font('Helvetica-Bold').fontSize(6.5).text(k.label.toUpperCase(), kx + 6, kpiY + 7, { width: kpiW - 14 });
      doc.fillColor(k.color).font('Helvetica-Bold').fontSize(13).text(k.val, kx + 6, kpiY + 19, { width: kpiW - 14 });
    });
    doc.y = kpiY + 54;

    // 1. Active Disaster Incidents
    doc.fillColor('#0F766E').font('Helvetica-Bold').fontSize(11).text('1. Active Disaster Incidents', startX);
    doc.moveDown(0.25);
    drawTable(
      doc,
      ['Incident Title', 'State', 'Type', 'Severity', 'Status', 'Affected'],
      [contentW * 0.32, contentW * 0.16, contentW * 0.13, contentW * 0.12, contentW * 0.13, contentW * 0.14],
      payload.disasters.slice(0, 12).map((d) => [
        d.title,
        d.state_name || 'India',
        d.disaster_type,
        d.severity,
        d.status,
        Number(d.affected_count || 0).toLocaleString('en-IN'),
      ]),
      '#0F766E',
      new Set([5])
    );

    // 2. Relief Camps
    doc.fillColor('#0F766E').font('Helvetica-Bold').fontSize(11).text('2. Relief Camp Occupancy & Coordinators', startX);
    doc.moveDown(0.25);
    drawTable(
      doc,
      ['Relief Shelter', 'State', 'Occupied / Cap.', 'Util %', 'Coordinator', 'Phone'],
      [contentW * 0.28, contentW * 0.15, contentW * 0.15, contentW * 0.09, contentW * 0.18, contentW * 0.15],
      payload.camps.slice(0, 12).map((c) => {
        const cap = Math.max(1, c.capacity);
        const pct = Math.round((c.current_occupancy / cap) * 100);
        return [
          c.name,
          c.state_name || 'India',
          `${c.current_occupancy.toLocaleString('en-IN')} / ${cap.toLocaleString('en-IN')}`,
          `${pct}%`,
          c.coordinator_name || 'Control Officer',
          c.contact_phone || '1077',
        ];
      }),
      '#1E293B',
      new Set([2, 3])
    );

    // 3. NDRF Battalions
    doc.fillColor('#0F766E').font('Helvetica-Bold').fontSize(11).text('3. NDRF Battalion Readiness', startX);
    doc.moveDown(0.25);
    drawTable(
      doc,
      ['Battalion', 'Base Location', 'Specialty', 'Personnel', 'Status'],
      [contentW * 0.16, contentW * 0.25, contentW * 0.30, contentW * 0.13, contentW * 0.16],
      payload.teams.slice(0, 10).map((t) => [
        t.battalion_code,
        `${t.base_city}${t.state_name ? `, ${t.state_name}` : ''}`,
        t.specialty,
        String(t.personnel_count),
        t.availability,
      ]),
      '#0F766E',
      new Set([3])
    );

    // 4. Relief Inventory
    doc.fillColor('#0F766E').font('Helvetica-Bold').fontSize(11).text('4. Regional Depot Inventory & Stock Health', startX);
    doc.moveDown(0.25);
    drawTable(
      doc,
      ['Resource Item', 'Depot', 'Available', 'Threshold', 'Health'],
      [contentW * 0.31, contentW * 0.25, contentW * 0.17, contentW * 0.13, contentW * 0.14],
      payload.resources.slice(0, 12).map((r) => [
        r.item_name,
        `${r.depot_city}${r.state_name ? `, ${r.state_name}` : ''}`,
        `${Number(r.quantity_available || 0).toLocaleString('en-IN')} ${r.unit}`,
        Number(r.reorder_threshold || 0).toLocaleString('en-IN'),
        r.quantity_available < r.reorder_threshold ? 'REORDER' : 'NOMINAL',
      ]),
      '#1E293B',
      new Set([2, 3])
    );

    // Footer emergency line
    if (doc.y > doc.page.height - 65) doc.addPage();
    doc.moveDown(0.6);
    doc.strokeColor('#E2E8F0').lineWidth(0.7).moveTo(startX, doc.y).lineTo(startX + contentW, doc.y).stroke();
    doc.moveDown(0.4);
    doc
      .fillColor('#475569')
      .font('Helvetica')
      .fontSize(8)
      .text(
        'Verified 24/7 Toll-Free Helplines: 112 (National Emergency)  •  1070 (State Relief)  •  1077 (District Control Room)  •  108 (Ambulance)',
        startX,
        doc.y,
        { align: 'center', width: contentW }
      );

    doc.end();
  });
}

export async function generateSituationReportPdf(
  payload: SituationReportPayload
): Promise<{ buffer: Buffer; engine: 'reportlab' | 'pdfkit' }> {
  const reportLabBuf = await tryReportLabPdf(payload);
  if (reportLabBuf) return { buffer: reportLabBuf, engine: 'reportlab' };
  const buffer = await buildPdfKitBuffer(payload);
  return { buffer, engine: 'pdfkit' };
}
