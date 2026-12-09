function pdfLiteral(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '?')
    .replace(/[\\()]/g, '\\$&')
    .replace(/[\r\n\t]/g, ' ')
    .slice(0, 180);
}

/**
 * Generates a small, valid, text-only PDF without third-party dependencies.
 * The caller provides already-tax-validated invoice/credit-note lines. Text is
 * normalized to printable ASCII because built-in Helvetica has no Unicode glyphs.
 */
export function buildSubscriptionPdf(lines: string[]): Uint8Array {
  const safeLines = lines.slice(0, 44).map(pdfLiteral);
  const commands = [
    'BT',
    '/F1 10 Tf',
    '48 790 Td',
    ...safeLines.flatMap((line, index) => [
      index === 0 ? `(${line}) Tj` : '0 -16 Td',
      ...(index === 0 ? [] : [`(${line}) Tj`]),
    ]),
    'ET',
  ].join('\n');

  const stream = new TextEncoder().encode(commands);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.byteLength} >>\nstream\n${commands}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n% NEXORA subscription document\n';
  const offsets = [0];
  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(new TextEncoder().encode(pdf).length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefOffset = new TextEncoder().encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}
