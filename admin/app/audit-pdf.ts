export interface AuditPdfItem {
  id: string;
  actor_id: string;
  subject_id: string | null;
  action: string;
  reason: string;
  created_at: string;
}

const ACTION_LABELS: Record<string, string> = {
  verify: 'Mechanic verified',
  reject: 'Mechanic profile rejected',
  suspend: 'Mechanic suspended',
  'open-dispute': 'Dispute opened',
  resolve: 'Dispute resolved',
  'report-review': 'Review reported',
  hide: 'Review hidden',
  dismiss: 'Review report dismissed',
  'approve-profile': 'Profile change approved',
  'reject-profile': 'Profile change rejected',
  ban: 'Account banned',
  unban: 'Ban lifted',
  penalty: 'Penalty recorded',
  'penalty-paid': 'Penalty marked as paid',
  'penalty-waive': 'Penalty waived',
  approved: 'Top-up approved',
  rejected: 'Top-up rejected',
  refund: 'Commission refunded',
  release: 'Commission hold released',
  'read.audit': 'Viewed audit history',
  'read.jobs': 'Viewed service requests',
  'read.mechanics': 'Viewed mechanic queue',
  'read.accounts': 'Viewed accounts',
  'read.cancellations': 'Viewed cancelled jobs',
  'read.disputes': 'Viewed disputes queue',
  'read.reports': 'Viewed review reports',
  'read.profiles': 'Viewed profile changes',
  'read.transfers': 'Viewed wallet top-ups',
  'read.topups': 'Viewed pending top-ups',
  'read.reconciliation': 'Checked wallet reconciliation',
};

const dhakaTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'Asia/Dhaka',
});

export function formatAuditAction(action: string): string {
  return ACTION_LABELS[action] ?? action.replaceAll(/[._-]+/g, ' ');
}

export function formatDhakaTime(value: string | Date): string {
  const date = typeof value === 'string' ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return String(value);
  return `${dhakaTime.format(date)} BDT`;
}

function sanitizePdfText(input: string): string {
  return input
    .replaceAll(/[\r\n\t]+/g, ' ')
    .replaceAll('—', '-')
    .replaceAll('–', '-')
    .replaceAll('·', '-')
    .replaceAll('’', "'")
    .replaceAll('‘', "'")
    .replaceAll('“', '"')
    .replaceAll('”', '"')
    .replaceAll('৳', 'BDT ')
    .replaceAll(/[^\x20-\x7e]/g, '?')
    .replaceAll('\\', '\\\\')
    .replaceAll('(', '\\(')
    .replaceAll(')', '\\)');
}

function wrapText(text: string, maxChars: number): string[] {
  const cleaned = text.replaceAll(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return ['(none)'];
  const words = cleaned.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
      }
      continue;
    }
    if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        current = '';
        for (let i = 0; i < word.length; i += maxChars) {
          const piece = word.slice(i, i + maxChars);
          if (i + maxChars >= word.length) current = piece;
          else lines.push(piece);
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawText(
  commands: string[],
  font: 'F1' | 'F2',
  size: number,
  x: number,
  y: number,
  text: string,
  rgb: [number, number, number] = [0.125, 0.173, 0.161],
) {
  commands.push(
    `${rgb[0]} ${rgb[1]} ${rgb[2]} rg`,
    `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${sanitizePdfText(text)}) Tj ET`,
  );
}

export function buildAuditPdf({
  scope,
  items,
  generatedAt = new Date(),
}: {
  scope: string;
  items: AuditPdfItem[];
  generatedAt?: Date;
}): Buffer {
  const pageWidth = 595;
  const pageHeight = 842;
  const marginX = 44;
  const bottomLimit = 68;
  const scopeTitle = scope ? scope[0]!.toUpperCase() + scope.slice(1) : 'Operations';

  const pages: string[][] = [];
  let commands: string[] = [];
  let y = 0;

  const startPage = (firstPage: boolean) => {
    commands = [];
    pages.push(commands);
    if (firstPage) {
      commands.push(`0.086 0.235 0.196 rg 0 ${pageHeight - 78} ${pageWidth} 78 re f`);
      drawText(
        commands,
        'F2',
        18,
        marginX,
        pageHeight - 36,
        'Mistri Operations - Audit Report',
        [1, 1, 1],
      );
      drawText(
        commands,
        'F1',
        10,
        marginX,
        pageHeight - 56,
        `Permission scope: ${scopeTitle}   |   Entries: ${items.length}   |   Exported: ${formatDhakaTime(generatedAt)}`,
        [0.84, 0.9, 0.85],
      );
      y = pageHeight - 104;
    } else {
      commands.push(`0.086 0.235 0.196 rg 0 ${pageHeight - 42} ${pageWidth} 42 re f`);
      drawText(
        commands,
        'F2',
        12,
        marginX,
        pageHeight - 26,
        `Mistri Operations - Audit Report (${scopeTitle}, continued)`,
        [1, 1, 1],
      );
      y = pageHeight - 68;
    }
  };

  startPage(true);

  if (!items.length) {
    drawText(commands, 'F1', 11, marginX, y, 'No audit entries were present on this page.');
  } else {
    for (const item of items) {
      const reasonLines = wrapText(`Reason: ${item.reason}`, 86);
      const idLine = item.subject_id
        ? `Staff ID: ${item.actor_id}   |   Record ID: ${item.subject_id}`
        : `Staff ID: ${item.actor_id}`;
      const blockHeight = 20 + reasonLines.length * 13 + 22;

      if (y - blockHeight < bottomLimit) {
        startPage(false);
      }

      drawText(
        commands,
        'F2',
        11,
        marginX,
        y,
        `#${item.id}  ${formatAuditAction(item.action)}  (${item.action})`,
      );
      drawText(
        commands,
        'F1',
        9,
        marginX,
        y - 14,
        formatDhakaTime(item.created_at),
        [0.29, 0.36, 0.32],
      );

      let lineY = y - 29;
      for (const line of reasonLines) {
        drawText(commands, 'F1', 10, marginX, lineY, line);
        lineY -= 13;
      }

      drawText(commands, 'F1', 8.5, marginX, lineY - 2, idLine, [0.35, 0.42, 0.38]);

      const dividerY = lineY - 14;
      commands.push(
        `0.82 0.86 0.84 RG 0.7 w ${marginX} ${dividerY} m ${pageWidth - marginX} ${dividerY} l S`,
      );
      y = dividerY - 16;
    }
  }

  const totalPages = pages.length;
  pages.forEach((pageCommands, index) => {
    drawText(
      pageCommands,
      'F1',
      8.5,
      marginX,
      30,
      `Page ${index + 1} of ${totalPages}   |   Mistri Operations Immutable Audit Log (Asia/Dhaka)`,
      [0.4, 0.46, 0.43],
    );
  });

  const objects: string[] = [];
  const pageObjectIds: number[] = [];

  for (let i = 0; i < totalPages; i += 1) {
    pageObjectIds.push(5 + i * 2);
  }

  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push(
    `<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`,
  );
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  objects.push(
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  );

  pages.forEach((pageCommands, index) => {
    const contentId = 6 + index * 2;
    const stream = pageCommands.join('\n');
    const byteLength = Buffer.byteLength(stream, 'latin1');
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    objects.push(`<< /Length ${byteLength} >>\nstream\n${stream}\nendstream`);
  });

  const parts: string[] = ['%PDF-1.4\n%\xff\xff\xff\xff\n'];
  const offsets: number[] = [0];
  let offset = Buffer.byteLength(parts[0]!, 'latin1');

  objects.forEach((body, idx) => {
    offsets.push(offset);
    const entry = `${idx + 1} 0 obj\n${body}\nendobj\n`;
    parts.push(entry);
    offset += Buffer.byteLength(entry, 'latin1');
  });

  const xrefOffset = offset;
  parts.push(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    parts.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  parts.push(
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`,
  );

  return Buffer.from(parts.join(''), 'latin1');
}
