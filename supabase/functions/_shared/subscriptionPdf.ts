function asciiText(value: string): string {
  const printable = value.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if ([...printable].some(character => character.charCodeAt(0) < 0x20 || character.charCodeAt(0) > 0x7e)) {
    // Helvetica's built-in encoding cannot represent every legal name/address.
    // Refuse the document rather than silently replacing customer data with '?'.
    throw new RangeError('SUBSCRIPTION_PDF_UNSUPPORTED_CHARACTER');
  }
  return printable;
}

function escapePdfLiteral(value: string): string {
  return value.replace(/[\\()]/g, '\\$&');
}

function wrapLine(value: string, maxWidth = 88): string[] {
  const normalized = asciiText(value);
  if (!normalized) return [''];
  const lines: string[] = [];
  let current = '';
  for (const word of normalized.split(' ')) {
    // Keep even an unusually long identifier visible by hard-wrapping it;
    // the PDF never silently clips a supplier/customer name at the edge.
    if (word.length > maxWidth) {
      if (current) { lines.push(current); current = ''; }
      for (let offset = 0; offset < word.length; offset += maxWidth) {
        lines.push(word.slice(offset, offset + maxWidth));
      }
      continue;
    }
    if (!current) current = word;
    else if (current.length + word.length + 1 <= maxWidth) current += ` ${word}`;
    else { lines.push(current); current = word; }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Generates a small valid text PDF without third-party dependencies. Input is
 * already-tax-validated invoice/credit-note content. Text is ASCII-normalized
 * for the built-in Helvetica font, wrapped before layout, and paginated rather
 * than clipped. Throws on unreasonable documents instead of silently omitting
 * their contents.
 */
export function buildSubscriptionPdf(lines: string[]): Uint8Array {
  const safeLines = lines.flatMap(line => wrapLine(String(line)));
  const linesPerPage = 48;
  const maxPages = 100;
  const pages: string[][] = [];
  for (let index = 0; index < safeLines.length; index += linesPerPage) {
    pages.push(safeLines.slice(index, index + linesPerPage));
  }
  if (pages.length > maxPages) throw new RangeError('SUBSCRIPTION_PDF_PAGE_LIMIT_EXCEEDED');
  if (!pages.length) pages.push(['']);

  const pageObjectIds = pages.map((_, index) => 4 + index * 2);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageObjectIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  for (const [index, page] of pages.entries()) {
    const commands = [
      'BT',
      '/F1 10 Tf',
      '48 790 Td',
      ...page.flatMap((line, lineIndex) => [
        lineIndex === 0 ? `(${escapePdfLiteral(line)}) Tj` : '0 -15 Td',
        ...(lineIndex === 0 ? [] : [`(${escapePdfLiteral(line)}) Tj`]),
      ]),
      'ET',
    ].join('\n');
    const contentObjectId = 5 + index * 2;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentObjectId} 0 R >>`,
      `<< /Length ${new TextEncoder().encode(commands).byteLength} >>\nstream\n${commands}\nendstream`,
    );
  }

  const encoder = new TextEncoder();
  let pdf = '%PDF-1.4\n% NEXORA subscription document\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(encoder.encode(pdf).byteLength);
    pdf += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`;
  }
  const xrefOffset = encoder.encode(pdf).byteLength;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) {
    pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(pdf);
}
