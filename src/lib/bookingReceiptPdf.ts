import type { Appointment } from '../types';
import type { Booking, Salon } from '../components/customer/model';
import { bookingTotalAmount, bookingPaidAmount, bookingRemainingDue } from './platformPayments';
import { activeBookingPass, bookingManageUrl, bookingVenue, bookingWindow } from '../components/customer/bookingExports';
import { supabase } from './supabase';
import { downloadWithProgress } from './downloads/downloadWithProgress';

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const RASTER_SCALE = 2;
const QR_VERSION = 4;
const QR_SIZE = QR_VERSION * 4 + 17;
const QR_DATA_CODEWORDS = 80;
const QR_ECC_CODEWORDS = 20;
const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export type BookingReceiptLineItem = {
  description: string;
  quantity: number;
  amount: number;
};

export type BookingReceiptModel = {
  bookingId: string;
  bookingReference: string;
  slotPassCode: string;
  slotRevision: number;
  status: string;
  salonName: string;
  branchName: string;
  logoUrl: string;
  address: string;
  phone: string;
  whatsapp: string;
  gstin: string;
  stylistName: string;
  appointmentDate: string;
  appointmentWindow: string;
  serviceItems: BookingReceiptLineItem[];
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentLabel: string;
  transactionId: string;
  refundedAmount: number;
  manageUrl: string;
};

function cleanText(value: unknown, maxLength = 500): string {
  return String(value ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function titleCase(value: unknown): string {
  return cleanText(value, 140).toLocaleLowerCase('en-IN').replace(/(^|[\s'’-])([a-z])/g, (_match, prefix: string, letter: string) => prefix + letter.toLocaleUpperCase('en-IN'));
}

function amountValue(value: unknown): number {
  const parsed = typeof value === 'string' ? Number(value.replace(/,/g, '').trim()) : Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
}

function serviceRows(booking: Booking, totalAmount: number): BookingReceiptLineItem[] {
  const payload = booking.payload && typeof booking.payload === 'object' ? booking.payload : {};
  const source: unknown[] = Array.isArray(payload.serviceItems) ? payload.serviceItems
    : Array.isArray(payload.lineItems) ? payload.lineItems
      : Array.isArray(payload.items) ? payload.items
        : Array.isArray(payload.services) ? payload.services : [];
  const rows: BookingReceiptLineItem[] = source.slice(0, 12).map((item: any) => {
    const quantityValue = Number(item?.quantity ?? item?.qty ?? 1);
    const quantity = Number.isFinite(quantityValue) ? Math.max(1, Math.min(20, Math.floor(quantityValue))) : 1;
    const hasLineTotal = item?.total !== undefined || item?.amount !== undefined;
    const rawAmount = item?.total ?? item?.amount ?? item?.price ?? item?.servicePrice ?? 0;
    const amount = amountValue(rawAmount) * (hasLineTotal ? 1 : quantity);
    return {
      description: cleanText(item?.name ?? item?.serviceName ?? item?.title ?? item?.description ?? 'Salon service', 160) || 'Salon service',
      quantity,
      amount: Math.round(amount * 100) / 100,
    };
  }).filter(item => item.amount > 0);

  if (!rows.length) {
    const description = cleanText(payload.serviceName ?? payload.service_name ?? 'Salon service', 160) || 'Salon service';
    return [{ description, quantity: 1, amount: Math.max(0, totalAmount) }];
  }

  const itemTotal = Math.round(rows.reduce((sum, item) => sum + item.amount, 0) * 100) / 100;
  const difference = Math.round((totalAmount - itemTotal) * 100) / 100;
  if (difference > 0.009) {
    rows.push({ description: 'Additional booking charges / add-ons', quantity: 1, amount: difference });
  } else if (difference < -0.009) {
    rows.push({ description: cleanText(payload.couponCode, 40) ? 'Discount / coupon ' + cleanText(payload.couponCode, 40) : 'Booking discount', quantity: 1, amount: difference });
  }
  return rows;
}

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(value);
}

function formatTime(value: Date): string {
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(value).toUpperCase();
}

export function buildBookingReceiptModel(booking: Booking, salon?: Salon, now = Date.now()): BookingReceiptModel {
  const payload = booking.payload && typeof booking.payload === 'object' ? booking.payload : {};
  const venue = bookingVenue(booking, salon);
  const totalAmount = bookingTotalAmount(booking);
  const paidAmount = bookingPaidAmount(booking);
  const balanceDue = booking.status === 'cancelled' ? 0 : bookingRemainingDue(booking);
  const window = bookingWindow(booking);
  const slotPassCode = activeBookingPass(booking, now) || '';
  const transactionId = cleanText(payload.paymentId || payload.razorpay_payment_id || '', 100);
  const refundedPaise = Math.max(0, Number(payload.refundedAmountPaise ?? 0));
  return {
    bookingId: booking.id,
    bookingReference: cleanText(booking.booking_reference || payload.bookingReference || payload.booking_reference || booking.id.replace(/-/g, '').toUpperCase(), 100),
    slotPassCode,
    slotRevision: Math.max(1, Number(booking.slot_revision ?? payload.slotRevision ?? payload.slot_revision ?? 1) || 1),
    status: cleanText(booking.status || payload.status || 'unknown', 40).toUpperCase(),
    salonName: cleanText(venue.salonName || 'Salon appointment', 140),
    branchName: cleanText(venue.name, 120),
    logoUrl: cleanText(venue.logoUrl, 1000),
    address: cleanText(venue.address, 1000),
    phone: cleanText(venue.phone, 40),
    whatsapp: cleanText(venue.whatsapp, 40),
    gstin: GSTIN_PATTERN.test(String(venue.gstin || '').toUpperCase()) ? String(venue.gstin).toUpperCase() : '',
    stylistName: titleCase(payload.stylistName || payload.professionalName || 'Salon professional'),
    appointmentDate: window ? formatDate(window.start) : cleanText(payload.date || 'Date unavailable', 60),
    appointmentWindow: window ? formatTime(window.start) + ' – ' + formatTime(window.end) + ' IST' : 'Appointment window unavailable',
    serviceItems: serviceRows(booking, totalAmount),
    totalAmount,
    paidAmount,
    balanceDue,
    paymentLabel: transactionId ? 'Amount Paid Online (Razorpay)' : 'Amount Paid',
    transactionId,
    refundedAmount: refundedPaise / 100,
    manageUrl: bookingManageUrl(booking.id),
  };
}

function toBookingRecord(appointment: Appointment): Booking {
  const raw = appointment as unknown as Record<string, any>;
  return {
    id: appointment.id,
    owner_id: '',
    status: appointment.status,
    booking_reference: appointment.bookingReference || raw.booking_reference,
    slot_pass_code: appointment.slotPassCode || raw.slot_pass_code,
    slot_revision: appointment.slotRevision || raw.slot_revision,
    branch_id: appointment.branchId || raw.branch_id,
    starts_at: appointment.startsAt || raw.starts_at,
    ends_at: appointment.endsAt || raw.ends_at,
    total_amount: appointment.total_amount ?? appointment.totalAmount ?? appointment.servicePrice,
    paid_amount: appointment.paid_amount ?? appointment.paidAmount ?? appointment.amountPaid,
    remaining_amount: appointment.remaining_amount ?? appointment.remainingAmount,
    payment_status: appointment.payment_status || appointment.paymentRecordStatus || appointment.paymentStatus,
    web_checkout_method: raw.web_checkout_method || raw.webCheckoutMethod || null,
    payload: {
      ...raw,
      serviceName: appointment.serviceName,
      servicePrice: appointment.servicePrice,
      amountPaid: appointment.amountPaid,
      paymentId: appointment.paymentId,
      orderId: appointment.orderId,
      stylistName: appointment.stylistName,
      date: appointment.date,
      time: appointment.time,
      branchId: appointment.branchId,
      branchName: appointment.branchName,
      bookingReference: appointment.bookingReference,
      slotPassCode: appointment.slotPassCode,
      slotRevision: appointment.slotRevision,
    },
  };
}

function bytesFromBase64(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const result = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) result[index] = binary.charCodeAt(index);
  return result;
}

function blobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Logo image could not be read.'));
    reader.readAsDataURL(blob);
  });
}

async function loadLogo(url: string): Promise<HTMLImageElement | null> {
  if (!url || typeof fetch !== 'function' || typeof Image === 'undefined') return null;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const controller = new AbortController();
    timeout = setTimeout(() => controller.abort(), 7000);
    const response = await fetch(url, { mode: 'cors', credentials: 'omit', signal: controller.signal });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (blob.size < 1 || blob.size > 5 * 1024 * 1024) return null;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(blob.type.toLowerCase())) return null;
    const dataUrl = await blobAsDataUrl(blob);
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Logo image could not be decoded.'));
      image.src = dataUrl;
    });
    return image.naturalWidth > 0 && image.naturalHeight > 0 ? image : null;
  } catch {
    return null;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: unknown, maxWidth: number): string[] {
  const paragraphs = String(text ?? '').split(/\r?\n/);
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const word of words) {
      const candidate = line ? line + ' ' + word : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      let fragment = '';
      for (const character of Array.from(word)) {
        const next = fragment + character;
        if (fragment && ctx.measureText(next).width > maxWidth) {
          lines.push(fragment);
          fragment = character;
        } else {
          fragment = next;
        }
      }
      line = fragment;
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : [''];
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: unknown,
  x: number,
  y: number,
  maxWidth: number,
  font: string,
  color: string,
  lineHeight: number,
  maxLines = 0,
): { bottom: number; lines: string[] } {
  ctx.font = font;
  ctx.fillStyle = color;
  let lines = wrapText(ctx, text, maxWidth);
  if (maxLines > 0 && lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines.length - 1;
    while (lines[last] && ctx.measureText(lines[last] + '…').width > maxWidth) {
      lines[last] = lines[last].slice(0, -1);
    }
    lines[last] += '…';
  }
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight));
  return { bottom: y + Math.max(1, lines.length) * lineHeight, lines };
}

function initials(value: string): string {
  const parts = cleanText(value, 120).split(/\s+/).filter(Boolean);
  if (!parts.length) return 'S';
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : parts[0].slice(0, 2)).toUpperCase();
}

function drawLogo(ctx: CanvasRenderingContext2D, model: BookingReceiptModel, image: HTMLImageElement | null): void {
  const x = 42, y = 36, size = 48;
  roundedRect(ctx, x, y, size, size, 11);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  if (image) {
    const scale = Math.min((size - 8) / image.naturalWidth, (size - 8) / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    ctx.save();
    roundedRect(ctx, x, y, size, size, 11);
    ctx.clip();
    ctx.drawImage(image, x + (size - width) / 2, y + (size - height) / 2, width, height);
    ctx.restore();
  } else {
    ctx.fillStyle = '#334155';
    ctx.font = '700 17px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(initials(model.salonName), x + size / 2, y + 30);
    ctx.textAlign = 'left';
  }
}

function statusColors(status: string): { background: string; foreground: string } {
  if (status === 'CONFIRMED') return { background: '#DCFCE7', foreground: '#166534' };
  if (status === 'PENDING') return { background: '#FEF3C7', foreground: '#92400E' };
  if (status === 'CANCELLED') return { background: '#FEE2E2', foreground: '#991B1B' };
  return { background: '#E2E8F0', foreground: '#334155' };
}

type PdfAnnotation = { x: number; y: number; width: number; height: number; url: string };
type RenderPage = { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; annotations: PdfAnnotation[] };

function newRenderPage(pageNumber: number, model: BookingReceiptModel, logo: HTMLImageElement | null): RenderPage {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_WIDTH * RASTER_SCALE;
  canvas.height = PAGE_HEIGHT * RASTER_SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('PDF canvas is not available in this browser.');
  ctx.scale(RASTER_SCALE, RASTER_SCALE);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  if (pageNumber === 1) {
    drawLogo(ctx, model, logo);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(model.salonName, 102, 52, 270);
    if (model.branchName) {
      ctx.fillStyle = '#475569';
      ctx.font = '600 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(model.branchName, 102, 68, 270);
    }
    let leftY = model.branchName ? 86 : 73;
    if (model.address) {
      const address = drawWrappedText(ctx, model.address, 102, leftY, 270, '9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', '#475569', 12);
      leftY = address.bottom + 1;
    }
    const contact = [
      model.phone ? 'Phone: ' + model.phone : '',
      model.whatsapp ? 'WhatsApp: ' + model.whatsapp : '',
      model.gstin ? 'GSTIN: ' + model.gstin : '',
    ].filter(Boolean).join('  ·  ');
    if (contact) {
      const details = drawWrappedText(ctx, contact, 102, leftY + 2, 285, '8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', '#64748B', 11);
      leftY = details.bottom;
    }

    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('APPOINTMENT RECEIPT', 553, 49);
    ctx.textAlign = 'left';
    const badge = statusColors(model.status);
    const badgeText = model.status || 'UNKNOWN';
    ctx.font = '700 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    const badgeWidth = Math.max(66, ctx.measureText(badgeText).width + 20);
    roundedRect(ctx, 553 - badgeWidth, 59, badgeWidth, 20, 10);
    ctx.fillStyle = badge.background;
    ctx.fill();
    ctx.fillStyle = badge.foreground;
    ctx.textAlign = 'center';
    ctx.fillText(badgeText, 553 - badgeWidth / 2, 72);
    ctx.textAlign = 'right';
    ctx.font = 'italic 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText('Booking record · Verified account data', 553, 94);
    ctx.textAlign = 'left';
    return { canvas, ctx, annotations: [], headerBottom: Math.max(132, leftY + 8) } as RenderPage & { headerBottom: number };
  }

  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('APPOINTMENT RECEIPT · ' + model.salonName, 42, 50);
  ctx.fillStyle = '#64748B';
  ctx.font = '9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('Continued booking details', 42, 66);
  return { canvas, ctx, annotations: [], headerBottom: 88 } as RenderPage & { headerBottom: number };
}

function qrMultiply(left: number, right: number): number {
  let result = 0;
  let a = left;
  let b = right;
  while (b > 0) {
    if (b & 1) result ^= a;
    b >>>= 1;
    a <<= 1;
    if (a & 0x100) a ^= 0x11D;
  }
  return result;
}

function qrGeneratorPolynomial(degree: number): number[] {
  let polynomial = [1];
  let root = 1;
  for (let index = 0; index < degree; index += 1) {
    const next = new Array(polynomial.length + 1).fill(0);
    for (let position = 0; position < polynomial.length; position += 1) {
      next[position] ^= polynomial[position];
      next[position + 1] ^= qrMultiply(polynomial[position], root);
    }
    polynomial = next;
    root = qrMultiply(root, 2);
  }
  return polynomial;
}

function qrErrorCorrection(data: number[], degree: number): number[] {
  const generator = qrGeneratorPolynomial(degree);
  const remainder = new Array(degree).fill(0);
  for (const value of data) {
    const factor = value ^ remainder[0];
    remainder.shift();
    remainder.push(0);
    for (let index = 0; index < degree; index += 1) remainder[index] ^= qrMultiply(generator[index + 1], factor);
  }
  return remainder;
}

function pushBits(target: number[], value: number, length: number): void {
  for (let index = length - 1; index >= 0; index -= 1) target.push((value >>> index) & 1);
}

function addFinder(matrix: Array<Array<boolean | null>>, reserved: boolean[][], left: number, top: number): void {
  for (let dy = -1; dy <= 7; dy += 1) {
    for (let dx = -1; dx <= 7; dx += 1) {
      const x = left + dx;
      const y = top + dy;
      if (x < 0 || y < 0 || x >= QR_SIZE || y >= QR_SIZE) continue;
      const distance = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
      matrix[y][x] = distance === 3 || distance <= 1;
      reserved[y][x] = true;
    }
  }
}

function addAlignment(matrix: Array<Array<boolean | null>>, reserved: boolean[][], centerX: number, centerY: number): void {
  for (let dy = -2; dy <= 2; dy += 1) {
    for (let dx = -2; dx <= 2; dx += 1) {
      const x = centerX + dx;
      const y = centerY + dy;
      const distance = Math.max(Math.abs(dx), Math.abs(dy));
      matrix[y][x] = distance !== 1;
      reserved[y][x] = true;
    }
  }
}

function setFormatInformation(matrix: Array<Array<boolean | null>>, reserved: boolean[][]): void {
  const formatData = (1 << 3) | 0;
  let remainder = formatData << 10;
  const generator = 0x537;
  for (let bit = 14; bit >= 10; bit -= 1) {
    if (((remainder >>> bit) & 1) !== 0) remainder ^= generator << (bit - 10);
  }
  const formatBits = ((formatData << 10) | remainder) ^ 0x5412;
  const bitAt = (index: number) => ((formatBits >>> index) & 1) !== 0;

  const place = (row: number, column: number, index: number) => {
    matrix[row][column] = bitAt(index);
    reserved[row][column] = true;
  };
  // First format copy around the upper-left finder, skipping timing modules.
  for (let index = 0; index < 6; index += 1) place(index, 8, index);
  place(7, 8, 6);
  place(8, 8, 7);
  place(8, 7, 8);
  for (let index = 9; index < 15; index += 1) place(8, 14 - index, index);
  // Second copy along the upper-right and lower-left finders.
  for (let index = 0; index < 8; index += 1) place(8, QR_SIZE - 1 - index, index);
  for (let index = 8; index < 15; index += 1) place(QR_SIZE - 15 + index, 8, index);
  matrix[QR_SIZE - 8][8] = true;
  reserved[QR_SIZE - 8][8] = true;
}

export function createSlotPassQrMatrix(value: string): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(String(value || '')));
  if (!bytes.length || bytes.length > 78) throw new RangeError('Slot pass is too long to encode as a QR code.');
  const bits: number[] = [];
  pushBits(bits, 0b0100, 4);
  pushBits(bits, bytes.length, 8);
  bytes.forEach(byte => pushBits(bits, byte, 8));
  const capacity = QR_DATA_CODEWORDS * 8;
  for (let index = 0; index < 4 && bits.length < capacity; index += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let index = 0; index < bits.length; index += 8) {
    let valueByte = 0;
    for (let offset = 0; offset < 8; offset += 1) valueByte = (valueByte << 1) | bits[index + offset];
    data.push(valueByte);
  }
  for (let pad = 0; data.length < QR_DATA_CODEWORDS; pad += 1) data.push(pad % 2 === 0 ? 0xEC : 0x11);
  const codewords = data.concat(qrErrorCorrection(data, QR_ECC_CODEWORDS));
  const matrix: Array<Array<boolean | null>> = Array.from({ length: QR_SIZE }, () => Array(QR_SIZE).fill(null));
  const reserved: boolean[][] = Array.from({ length: QR_SIZE }, () => Array(QR_SIZE).fill(false));

  addFinder(matrix, reserved, 0, 0);
  addFinder(matrix, reserved, QR_SIZE - 7, 0);
  addFinder(matrix, reserved, 0, QR_SIZE - 7);
  addAlignment(matrix, reserved, QR_SIZE - 7, QR_SIZE - 7);

  for (let index = 8; index < QR_SIZE - 8; index += 1) {
    const dark = index % 2 === 0;
    if (!reserved[6][index]) {
      matrix[6][index] = dark;
      reserved[6][index] = true;
    }
    if (!reserved[index][6]) {
      matrix[index][6] = dark;
      reserved[index][6] = true;
    }
  }
  setFormatInformation(matrix, reserved);

  let bitIndex = 0;
  let upward = true;
  for (let right = QR_SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < QR_SIZE; vertical += 1) {
      const row = upward ? QR_SIZE - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset += 1) {
        const column = right - offset;
        if (reserved[row][column]) continue;
        let dark = false;
        if (bitIndex < codewords.length * 8) {
          dark = ((codewords[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1) !== 0;
        }
        bitIndex += 1;
        if ((row + column) % 2 === 0) dark = !dark;
        matrix[row][column] = dark;
      }
    }
    upward = !upward;
  }
  return matrix.map(row => row.map(value => value === true));
}

function drawQr(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, boxSize: number): void {
  const matrix = createSlotPassQrMatrix(value);
  const quietZone = 4;
  const total = matrix.length + quietZone * 2;
  const moduleSize = boxSize / total;
  roundedRect(ctx, x, y, boxSize, boxSize, 4);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.fillStyle = '#0F172A';
  for (let row = 0; row < matrix.length; row += 1) {
    for (let column = 0; column < matrix.length; column += 1) {
      if (matrix[row][column]) {
        ctx.fillRect(x + (column + quietZone) * moduleSize, y + (row + quietZone) * moduleSize, moduleSize + 0.05, moduleSize + 0.05);
      }
    }
  }
}

function drawBookingSummary(ctx: CanvasRenderingContext2D, model: BookingReceiptModel, top: number): number {
  const x = 42, width = 511, height = 150;
  roundedRect(ctx, x, top, width, height, 10);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 10px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('BOOKING & SLOT PASS', x + 16, top + 23);
  ctx.fillStyle = '#CBD5E1';
  ctx.fillRect(x + 16, top + 33, width - 32, 0.6);

  const leftX = x + 16, rightX = x + 275, colWidth = 215;
  const labelFont = '600 7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const valueFont = '600 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.font = labelFont;
  ctx.fillStyle = '#64748B';
  ctx.fillText('BOOKING REFERENCE', leftX, top + 50);
  ctx.fillText('APPOINTMENT DATE & WINDOW', rightX, top + 50);
  ctx.font = valueFont;
  ctx.fillStyle = '#0F172A';
  drawWrappedText(ctx, model.bookingReference, leftX, top + 65, colWidth, valueFont, '#0F172A', 11, 2);
  drawWrappedText(ctx, model.appointmentDate + ' · ' + model.appointmentWindow, rightX, top + 65, colWidth, valueFont, '#0F172A', 11, 3);

  ctx.font = labelFont;
  ctx.fillStyle = '#64748B';
  ctx.fillText('BOOKING ID', leftX, top + 91);
  ctx.fillText('ASSIGNED PROFESSIONAL', rightX, top + 91);
  drawWrappedText(ctx, model.bookingId, leftX, top + 106, colWidth, '8px ui-monospace, SFMono-Regular, Menlo, monospace', '#334155', 10, 2);
  drawWrappedText(ctx, model.stylistName, rightX, top + 106, colWidth, valueFont, '#0F172A', 11, 2);

  ctx.font = labelFont;
  ctx.fillStyle = '#64748B';
  ctx.fillText('SLOT PASS CODE', leftX, top + 130);
  const pass = model.slotPassCode || 'Not active or unavailable';
  const badgeWidth = Math.min(colWidth, Math.max(108, ctx.measureText(pass).width + 14));
  roundedRect(ctx, rightX, top + 116, badgeWidth, 24, 5);
  ctx.fillStyle = model.slotPassCode ? '#E0E7FF' : '#E2E8F0';
  ctx.fill();
  ctx.font = '700 7px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.fillStyle = '#3730A3';
  drawWrappedText(ctx, pass, rightX + 7, top + 131, badgeWidth - 14, '700 7px ui-monospace, SFMono-Regular, Menlo, monospace', '#3730A3', 8, 2);
  return top + height;
}

function drawServiceHeader(ctx: CanvasRenderingContext2D, top: number): number {
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('SERVICE & PAYMENT BREAKDOWN', 42, top + 14);
  roundedRect(ctx, 42, top + 25, 511, 28, 4);
  ctx.fillStyle = '#F1F5F9';
  ctx.fill();
  ctx.font = '700 7.5px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('SERVICE DESCRIPTION', 54, top + 43);
  ctx.textAlign = 'right';
  ctx.fillText('AMOUNT', 541, top + 43);
  ctx.textAlign = 'left';
  return top + 59;
}

function drawServiceRow(ctx: CanvasRenderingContext2D, item: BookingReceiptLineItem, top: number): number {
  const descriptionFont = '500 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.font = descriptionFont;
  const lines = wrapText(ctx, item.description, 355);
  const rowHeight = Math.max(34, Math.max(1, lines.length) * 11 + 13);
  ctx.fillStyle = '#0F172A';
  lines.forEach((line, index) => ctx.fillText(line, 54, top + 15 + index * 11));
  if (item.quantity > 1) {
    ctx.font = '7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText('Qty ' + item.quantity, 54, top + rowHeight - 3);
  }
  ctx.font = '600 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = item.amount < 0 ? '#B91C1C' : '#0F172A';
  ctx.textAlign = 'right';
  ctx.fillText(formatINR(item.amount), 541, top + 16);
  ctx.textAlign = 'left';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  ctx.moveTo(42, top + rowHeight);
  ctx.lineTo(553, top + rowHeight);
  ctx.stroke();
  return top + rowHeight;
}

function formatINR(value: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
}

function drawTotals(ctx: CanvasRenderingContext2D, model: BookingReceiptModel, top: number): number {
  const x = 284, width = 269;
  ctx.font = '500 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText('Total Amount', x + 10, top + 15);
  ctx.font = '600 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'right';
  ctx.fillText(formatINR(model.totalAmount), x + width - 10, top + 15);
  ctx.textAlign = 'left';

  ctx.font = '500 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#475569';
  ctx.fillText(model.paymentLabel, x + 10, top + 34);
  ctx.font = '600 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.textAlign = 'right';
  ctx.fillText('− ' + formatINR(model.paidAmount), x + width - 10, top + 34);
  ctx.textAlign = 'left';

  let nextY = top + 47;
  if (model.transactionId) {
    ctx.font = '7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#64748B';
    const txn = drawWrappedText(ctx, 'Txn ID: ' + model.transactionId, x + 10, nextY, width - 20, '7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', '#64748B', 9, 2);
    nextY = txn.bottom + 2;
  }
  if (model.refundedAmount > 0) {
    ctx.font = '500 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#92400E';
    ctx.fillText('Refunded to original method', x + 10, nextY + 9);
    ctx.textAlign = 'right';
    ctx.fillText(formatINR(model.refundedAmount), x + width - 10, nextY + 9);
    ctx.textAlign = 'left';
    nextY += 18;
  }

  roundedRect(ctx, x, nextY + 4, width, 34, 6);
  ctx.fillStyle = '#F0FDF4';
  ctx.fill();
  ctx.strokeStyle = '#BBF7D0';
  ctx.stroke();
  ctx.font = '700 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#166534';
  ctx.fillText('BALANCE DUE AT SALON', x + 10, nextY + 25);
  ctx.font = '700 12px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(formatINR(model.balanceDue), x + width - 10, nextY + 26);
  ctx.textAlign = 'left';
  return nextY + 45;
}

function drawVerification(ctx: CanvasRenderingContext2D, page: RenderPage, model: BookingReceiptModel, top: number): void {
  const boxHeight = 116;
  roundedRect(ctx, 42, top, 511, boxHeight, 8);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();
  if (model.slotPassCode) {
    drawQr(ctx, model.slotPassCode, 54, top + 12, 88);
    ctx.font = '600 7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'center';
    ctx.fillText('SLOT PASS QR', 98, top + 108);
    ctx.textAlign = 'left';
  } else {
    ctx.font = '700 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillStyle = '#64748B';
    ctx.fillText('SLOT PASS QR', 58, top + 34);
    ctx.font = '7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText('No active slot pass is available for this booking.', 58, top + 49);
  }

  ctx.font = '700 9px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#0F172A';
  ctx.fillText('Manage your appointment', 164, top + 26);
  ctx.font = '8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#475569';
  drawWrappedText(ctx, 'Open the secure customer booking page to view, manage or reschedule this appointment.', 164, top + 43, 365, '8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', '#475569', 11, 3);
  const linkText = 'Manage or Reschedule Booking';
  ctx.font = '700 8px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#4338CA';
  ctx.fillText(linkText, 164, top + 91);
  const linkWidth = Math.min(365, ctx.measureText(linkText).width + 2);
  ctx.strokeStyle = '#4338CA';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(164, top + 93);
  ctx.lineTo(164 + linkWidth, top + 93);
  ctx.stroke();
  page.annotations.push({ x: 164, y: top + 78, width: linkWidth, height: 18, url: model.manageUrl });
}

function drawFooter(ctx: CanvasRenderingContext2D, pageNumber: number, totalPages: number): void {
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(42, 766);
  ctx.lineTo(553, 766);
  ctx.stroke();
  drawWrappedText(
    ctx,
    'This is an appointment confirmation receipt, not a GST tax invoice. Any applicable GST tax invoice is issued separately. Salon policies apply.',
    42,
    782,
    355,
    '7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    '#94A3B8',
    9,
    3,
  );
  ctx.font = '600 7px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.textAlign = 'right';
  ctx.fillText('Powered by NEXORA SalonOS', 553, 817);
  ctx.textAlign = 'left';
  ctx.fillText('Page ' + pageNumber + ' of ' + totalPages, 42, 817);
}

export type RenderedReceiptPage = { jpeg: Uint8Array; annotations: PdfAnnotation[] };

async function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.96);
  if (!dataUrl.startsWith('data:image/jpeg;base64,')) throw new Error('The browser could not render the PDF page.');
  return bytesFromBase64(dataUrl);
}

async function renderReceiptPages(model: BookingReceiptModel, logo: HTMLImageElement | null): Promise<RenderedReceiptPage[]> {
  const pages: RenderPage[] = [];
  let page = newRenderPage(1, model, logo);
  pages.push(page);
  let y = (page as RenderPage & { headerBottom: number }).headerBottom + 12;

  const startContinuation = () => {
    page = newRenderPage(pages.length + 1, model, logo);
    pages.push(page);
    y = (page as RenderPage & { headerBottom: number }).headerBottom + 16;
  };
  const ensureSpace = (height: number) => {
    if (y + height > 744) startContinuation();
  };

  ensureSpace(165);
  y = drawBookingSummary(page.ctx, model, y);
  y += 16;
  y = drawServiceHeader(page.ctx, y);
  for (const item of model.serviceItems) {
    const lines = wrapText(page.ctx, item.description, 355);
    const rowHeight = Math.max(34, Math.max(1, lines.length) * 11 + 13);
    if (y + rowHeight > 744) {
      startContinuation();
      y = drawServiceHeader(page.ctx, y);
    }
    y = drawServiceRow(page.ctx, item, y);
  }

  const estimatedTotalsHeight = model.transactionId ? 110 : 80;
  ensureSpace(estimatedTotalsHeight);
  y += 10;
  y = drawTotals(page.ctx, model, y);
  ensureSpace(128);
  y += 10;
  drawVerification(page.ctx, page, model, y);

  const rendered: RenderedReceiptPage[] = [];
  for (let index = 0; index < pages.length; index += 1) {
    const current = pages[index];
    drawFooter(current.ctx, index + 1, pages.length);
    rendered.push({ jpeg: await canvasToJpeg(current.canvas), annotations: current.annotations });
  }
  return rendered;
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function hexBytes(value: string): string {
  return Array.from(new TextEncoder().encode(value), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function buildRasterPdf(pages: RenderedReceiptPage[]): Uint8Array {
  if (!pages.length) throw new Error('No receipt pages were rendered.');
  const objects = new Map<number, Uint8Array>();
  const pageIds: number[] = [];
  let nextId = 3;
  const pageHeight = PAGE_HEIGHT;
  const pageWidth = PAGE_WIDTH;

  for (const page of pages) {
    const pageId = nextId++;
    const imageId = nextId++;
    const contentId = nextId++;
    const annotationIds = page.annotations.map(() => nextId++);
    pageIds.push(pageId);

    const content = utf8('q\n' + pageWidth + ' 0 0 ' + pageHeight + ' 0 0 cm\n/Im0 Do\nQ\n');
    const imageHeader = utf8('<< /Type /XObject /Subtype /Image /Width ' + (PAGE_WIDTH * RASTER_SCALE) + ' /Height ' + (PAGE_HEIGHT * RASTER_SCALE) + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + page.jpeg.length + ' >>\nstream\n');
    const imageBody = concatBytes([imageHeader, page.jpeg, utf8('\nendstream')]);
    objects.set(imageId, imageBody);
    objects.set(contentId, concatBytes([utf8('<< /Length ' + content.length + ' >>\nstream\n'), content, utf8('endstream')]));

    const annotations = page.annotations.map((annotation, index) => {
      const bottom = pageHeight - annotation.y - annotation.height;
      const top = pageHeight - annotation.y;
      const uri = '<' + hexBytes(annotation.url) + '>';
      objects.set(annotationIds[index], utf8(
        '<< /Type /Annot /Subtype /Link /Rect [' +
        annotation.x.toFixed(2) + ' ' + bottom.toFixed(2) + ' ' +
        (annotation.x + annotation.width).toFixed(2) + ' ' + top.toFixed(2) +
        '] /Border [0 0 0] /A << /S /URI /URI ' + uri + ' >> >>',
      ));
      return annotationIds[index];
    });
    objects.set(pageId, utf8(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight +
      '] /Resources << /XObject << /Im0 ' + imageId + ' 0 R >> >> /Contents ' + contentId + ' 0 R' +
      (annotations.length ? ' /Annots [' + annotations.map(id => id + ' 0 R').join(' ') + ']' : '') +
      ' >>',
    ));
  }

  objects.set(1, utf8('<< /Type /Catalog /Pages 2 0 R >>'));
  objects.set(2, utf8('<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>'));
  const infoId = nextId++;
  objects.set(infoId, utf8('<< /Title <' + hexBytes('NEXORA Appointment Receipt') + '> /Creator <' + hexBytes('NEXORA SalonOS') + '> >>'));

  const parts: Uint8Array[] = [utf8('%PDF-1.4\n%âãÏÓ\n')];
  const offsets = new Array(nextId).fill(0);
  let offset = parts[0].length;
  for (let id = 1; id < nextId; id += 1) {
    const body = objects.get(id);
    if (!body) throw new Error('PDF object ' + id + ' was not generated.');
    const prefix = utf8(id + ' 0 obj\n');
    const suffix = utf8('\nendobj\n');
    offsets[id] = offset;
    parts.push(prefix, body, suffix);
    offset += prefix.length + body.length + suffix.length;
  }
  const xrefOffset = offset;
  let xref = 'xref\n0 ' + nextId + '\n0000000000 65535 f \n';
  for (let id = 1; id < nextId; id += 1) xref += String(offsets[id]).padStart(10, '0') + ' 00000 n \n';
  xref += 'trailer\n<< /Size ' + nextId + ' /Root 1 0 R /Info ' + infoId + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  parts.push(utf8(xref));
  return concatBytes(parts);
}

function downloadBlob(blob: Blob, fileName: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
}

export async function downloadBookingReceiptPdf(booking: Booking, salon?: Salon): Promise<{ fileName: string; byteLength: number }> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') throw new Error('PDF downloads are available in the customer app browser.');

  // The customer pass read model checks ownership, current revision and
  // invalidation in the database. Never print a locally cached stale pass.
  let receiptBooking: Booking = { ...booking, slot_pass_code: null };
  try {
    const { data, error } = await supabase.rpc('studioflow_customer_booking_pass', { p_booking: booking.id });
    if (!error && data && typeof data === 'object') {
      receiptBooking = {
        ...booking,
        status: cleanText(data.status || booking.status, 40),
        booking_reference: cleanText(data.reference || booking.booking_reference, 100),
        slot_revision: Number(data.revision) > 0 ? Number(data.revision) : booking.slot_revision,
        slot_pass_code: typeof data.slotPass === 'string' && data.slotPass.trim() ? data.slotPass.trim() : null,
        starts_at: typeof data.startsAt === 'string' ? data.startsAt : booking.starts_at,
        ends_at: typeof data.endsAt === 'string' ? data.endsAt : booking.ends_at,
      };
    }
  } catch {
    // Receipt generation remains available offline; the slot-pass QR is omitted.
  }

  const model = buildBookingReceiptModel(receiptBooking, salon);
  const logo = await loadLogo(model.logoUrl);
  const pages = await renderReceiptPages(model, logo);
  const pdf = buildRasterPdf(pages);
  const shortId = cleanText(booking.id.slice(0, 8), 12).toLowerCase().replace(/[^a-z0-9]/g, '') || 'booking';
  const fileName = 'nexora-' + shortId + '-receipt.pdf';
  const downloaded = await downloadWithProgress(new Blob([pdf], { type: 'application/pdf' }), fileName);
  return { fileName: downloaded.fileName, byteLength: downloaded.byteLength };
}

export async function downloadAppointmentReceiptPdf(appointment: Appointment): Promise<{ fileName: string; byteLength: number }> {
  return downloadBookingReceiptPdf(toBookingRecord(appointment));
}
