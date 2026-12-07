export type PrinterConnectionType = 'browser' | 'bluetooth' | 'usb';
export type PrinterPaperSize = '58mm' | '80mm' | 'a4';

export interface PrinterConfig {
  connectionType: PrinterConnectionType;
  paperSize: PrinterPaperSize;
  autoPrint: boolean;
  copies: number;
  printerName: string;
  deviceId: string;
}

export interface EscPosReceiptItem {
  name: string;
  qty: number;
  unit?: string;
  price: number;
}

export interface EscPosReceiptPayload {
  storeName: string;
  address?: string;
  phone?: string;
  saleNumber: string;
  dateText: string;
  cashierName: string;
  memberName?: string;
  items: EscPosReceiptItem[];
  subtotal: number;
  discount: number;
  discountPercentage?: number;
  total: number;
  paidCash?: number;
  paidDeposit?: number;
  paidCredit?: number;
  change?: number;
  footerNotes?: string;
}

export const PRINTER_CONFIG_STORAGE_KEY = 'simkop_pos_printer_config';
export const PRINTER_CONFIG_EVENT = 'simkop-printer-config-changed';
const DYNAMIC_PRINT_STYLE_ID = 'simkop-dynamic-print-style';

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  connectionType: 'browser',
  paperSize: '80mm',
  autoPrint: false,
  copies: 1,
  printerName: 'Printer Default Sistem (OS)',
  deviceId: '',
};

function sanitizeConnectionType(value: unknown): PrinterConnectionType {
  if (value === 'bluetooth' || value === 'usb' || value === 'browser') {
    return value;
  }
  return 'browser';
}

function sanitizePaperSize(value: unknown): PrinterPaperSize {
  if (value === '58mm' || value === '80mm' || value === 'a4') {
    return value;
  }
  return '80mm';
}

function clampCopies(value: unknown): number {
  const num = Math.trunc(Number(value));
  if (!Number.isFinite(num) || num < 1) return 1;
  if (num > 5) return 5;
  return num;
}

export function hasSavedPrinterConfig(): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    return localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function getPrinterConfig(): PrinterConfig {
  try {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_PRINTER_CONFIG };
    }
    const raw = localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PRINTER_CONFIG };
    }
    const parsed = JSON.parse(raw) as Partial<PrinterConfig>;
    return {
      connectionType: sanitizeConnectionType(parsed.connectionType),
      paperSize: sanitizePaperSize(parsed.paperSize),
      autoPrint: Boolean(parsed.autoPrint),
      copies: clampCopies(parsed.copies ?? 1),
      printerName:
        typeof parsed.printerName === 'string' && parsed.printerName.trim()
          ? parsed.printerName.trim()
          : DEFAULT_PRINTER_CONFIG.printerName,
      deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : '',
    };
  } catch {
    return { ...DEFAULT_PRINTER_CONFIG };
  }
}

export function savePrinterConfig(partial: Partial<PrinterConfig>): PrinterConfig {
  const current = getPrinterConfig();
  const next: PrinterConfig = {
    connectionType:
      partial.connectionType !== undefined
        ? sanitizeConnectionType(partial.connectionType)
        : current.connectionType,
    paperSize:
      partial.paperSize !== undefined
        ? sanitizePaperSize(partial.paperSize)
        : current.paperSize,
    autoPrint:
      partial.autoPrint !== undefined ? Boolean(partial.autoPrint) : current.autoPrint,
    copies: partial.copies !== undefined ? clampCopies(partial.copies) : current.copies,
    printerName:
      partial.printerName !== undefined
        ? String(partial.printerName || '').trim() || DEFAULT_PRINTER_CONFIG.printerName
        : current.printerName,
    deviceId:
      partial.deviceId !== undefined ? String(partial.deviceId || '') : current.deviceId,
  };

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRINTER_CONFIG_STORAGE_KEY, JSON.stringify(next));
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(PRINTER_CONFIG_EVENT, { detail: next }));
    }
  } catch {
    // ignore storage / event errors in restricted contexts
  }

  return next;
}

// ============================================================================
// Web Bluetooth & WebSerial Direct ESC/POS Connection State
// ============================================================================

interface BluetoothCharacteristicLike {
  writeValueWithResponse?: (value: BufferSource) => Promise<void>;
  writeValueWithoutResponse?: (value: BufferSource) => Promise<void>;
  writeValue?: (value: BufferSource) => Promise<void>;
  properties?: { write?: boolean; writeWithoutResponse?: boolean };
}

interface BluetoothDeviceLike {
  id?: string;
  name?: string;
  gatt?: {
    connected?: boolean;
    connect: () => Promise<{
      getPrimaryServices: () => Promise<
        Array<{
          getCharacteristics: () => Promise<BluetoothCharacteristicLike[]>;
        }>
      >;
    }>;
    disconnect?: () => void;
  };
}

interface SerialPortLike {
  writable?: WritableStream<Uint8Array> | null;
  open: (options: { baudRate: number }) => Promise<void>;
  close?: () => Promise<void>;
}

let activeBluetoothDevice: BluetoothDeviceLike | null = null;
let activeBluetoothCharacteristic: BluetoothCharacteristicLike | null = null;
let activeSerialPort: SerialPortLike | null = null;

export function isWebBluetoothSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator &&
    typeof (navigator as unknown as { bluetooth?: { requestDevice?: unknown } }).bluetooth
      ?.requestDevice === 'function'
  );
}

export function isWebSerialSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serial' in navigator &&
    typeof (navigator as unknown as { serial?: { requestPort?: unknown } }).serial
      ?.requestPort === 'function'
  );
}

export function getActiveDirectPrinterStatus(): {
  bluetoothConnected: boolean;
  bluetoothName: string | null;
  usbConnected: boolean;
} {
  return {
    bluetoothConnected: Boolean(
      activeBluetoothDevice?.gatt?.connected && activeBluetoothCharacteristic
    ),
    bluetoothName: activeBluetoothDevice?.name || null,
    usbConnected: Boolean(activeSerialPort && activeSerialPort.writable),
  };
}

export async function connectBluetoothPrinter(): Promise<{
  deviceId: string;
  printerName: string;
}> {
  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Browser ini tidak mendukung Web Bluetooth. Gunakan Chrome/Edge desktop atau pilih koneksi Browser Print.'
    );
  }

  const navBluetooth = (
    navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: {
          acceptAllDevices: boolean;
          optionalServices: string[];
        }) => Promise<BluetoothDeviceLike>;
      };
    }
  ).bluetooth;

  const device = await navBluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: [
      '000018f0-0000-1000-8000-00805f9b34fb',
      'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
      '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    ],
  });

  if (!device.gatt) {
    throw new Error('Perangkat Bluetooth tidak memiliki layanan GATT yang kompatibel.');
  }

  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writableChar: BluetoothCharacteristicLike | null = null;

  for (const service of services) {
    const chars = await service.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties?.write || ch.properties?.writeWithoutResponse) {
        writableChar = ch;
        break;
      }
    }
    if (writableChar) break;
  }

  if (!writableChar) {
    throw new Error(
      'Karakteristik cetak ESC/POS tidak ditemukan pada perangkat Bluetooth ini.'
    );
  }

  activeBluetoothDevice = device;
  activeBluetoothCharacteristic = writableChar;

  return {
    deviceId: device.id || 'bt-printer',
    printerName: device.name || 'Printer Bluetooth ESC/POS',
  };
}

export async function connectUsbSerialPrinter(baudRate = 9600): Promise<{
  deviceId: string;
  printerName: string;
}> {
  if (!isWebSerialSupported()) {
    throw new Error(
      'Browser ini tidak mendukung WebSerial USB. Gunakan Chrome/Edge atau pilih koneksi Browser Print (Driver OS).'
    );
  }

  const navSerial = (
    navigator as unknown as {
      serial: { requestPort: () => Promise<SerialPortLike> };
    }
  ).serial;

  const port = await navSerial.requestPort();
  if (!port.writable) {
    await port.open({ baudRate });
  }

  activeSerialPort = port;

  return {
    deviceId: 'usb-serial-escpos',
    printerName: 'Printer USB/Serial ESC/POS',
  };
}

export async function disconnectDirectPrinter(type: PrinterConnectionType): Promise<void> {
  if (type === 'bluetooth' && activeBluetoothDevice?.gatt?.connected) {
    activeBluetoothDevice.gatt.disconnect?.();
    activeBluetoothDevice = null;
    activeBluetoothCharacteristic = null;
  }
  if (type === 'usb' && activeSerialPort) {
    try {
      await activeSerialPort.close?.();
    } catch {
      // ignore close error
    }
    activeSerialPort = null;
  }
}

// ============================================================================
// ESC/POS Command Generator & Direct Byte Writer
// ============================================================================

function formatIdr(amount: number): string {
  return `Rp ${Math.round(Number(amount) || 0).toLocaleString('id-ID')}`;
}

function padPair(left: string, right: string, width: number): string {
  const cleanLeft = left.replace(/\s+/g, ' ').trim();
  const cleanRight = right.replace(/\s+/g, ' ').trim();
  if (cleanLeft.length + cleanRight.length + 1 <= width) {
    return cleanLeft + ' '.repeat(width - cleanLeft.length - cleanRight.length) + cleanRight;
  }
  const maxLeft = Math.max(4, width - cleanRight.length - 1);
  return `${cleanLeft.slice(0, maxLeft)} ${cleanRight}`;
}

function wrapText(text: string, width: number): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word.slice(0, width);
    } else if (current.length + 1 + word.length <= width) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word.slice(0, width);
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildEscPosReceiptBytes(
  payload: EscPosReceiptPayload,
  paperSize: PrinterPaperSize
): Uint8Array {
  const lineWidth = paperSize === '58mm' ? 32 : 48;
  const separator = '-'.repeat(lineWidth);
  const chunks: number[] = [];

  const pushBytes = (...bytes: number[]) => {
    for (const b of bytes) chunks.push(b);
  };

  const encoder = new TextEncoder();
  const pushText = (text: string) => {
    const encoded = encoder.encode(text);
    for (const b of encoded) chunks.push(b);
  };

  const pushLine = (text = '') => {
    pushText(text + '\n');
  };

  // ESC @ (Initialize printer)
  pushBytes(0x1b, 0x40);
  // Center align + Bold On for store header
  pushBytes(0x1b, 0x61, 0x01);
  pushBytes(0x1b, 0x45, 0x01);
  for (const line of wrapText(payload.storeName, lineWidth)) {
    pushLine(line);
  }
  pushBytes(0x1b, 0x45, 0x00);

  if (payload.address) {
    for (const line of wrapText(payload.address, lineWidth)) {
      pushLine(line);
    }
  }
  if (payload.phone) {
    pushLine(`Telp: ${payload.phone}`);
  }

  // Left align for body
  pushBytes(0x1b, 0x61, 0x00);
  pushLine(separator);
  pushLine(padPair('No. Trx', payload.saleNumber, lineWidth));
  pushLine(padPair('Waktu', payload.dateText, lineWidth));
  pushLine(padPair('Kasir', payload.cashierName, lineWidth));
  if (payload.memberName) {
    pushLine(padPair('Anggota', payload.memberName, lineWidth));
  }
  pushLine(separator);

  for (const item of payload.items) {
    for (const nameLine of wrapText(item.name, lineWidth)) {
      pushLine(nameLine);
    }
    const qtyLabel = `${item.qty} ${item.unit || 'pcs'} x ${Math.round(item.price).toLocaleString('id-ID')}`;
    const subtotalLabel = formatIdr(item.qty * item.price);
    pushLine(padPair(qtyLabel, subtotalLabel, lineWidth));
  }

  pushLine(separator);
  pushLine(padPair('Subtotal', formatIdr(payload.subtotal), lineWidth));
  if (payload.discount > 0) {
    const pct = payload.discountPercentage ?? 0;
    pushLine(padPair(`Diskon (${pct}%)`, `-${formatIdr(payload.discount)}`, lineWidth));
  }
  pushBytes(0x1b, 0x45, 0x01);
  pushLine(padPair('TOTAL', formatIdr(payload.total), lineWidth));
  pushBytes(0x1b, 0x45, 0x00);

  if (payload.paidCash && payload.paidCash > 0) {
    pushLine(padPair('Tunai', formatIdr(payload.paidCash), lineWidth));
  }
  if (payload.paidDeposit && payload.paidDeposit > 0) {
    pushLine(padPair('Simpanan Belanja', formatIdr(payload.paidDeposit), lineWidth));
  }
  if (payload.paidCredit && payload.paidCredit > 0) {
    pushLine(padPair('Bon Toko', formatIdr(payload.paidCredit), lineWidth));
  }
  if (payload.change !== undefined) {
    pushLine(padPair('Kembalian', formatIdr(payload.change), lineWidth));
  }

  if (payload.footerNotes) {
    pushLine(separator);
    pushBytes(0x1b, 0x61, 0x01);
    for (const line of wrapText(payload.footerNotes, lineWidth)) {
      pushLine(line);
    }
    pushBytes(0x1b, 0x61, 0x00);
  }

  // Feed 3 lines and partial cut (GS V 66 0)
  pushLine('');
  pushLine('');
  pushLine('');
  pushBytes(0x1d, 0x56, 0x42, 0x00);

  return new Uint8Array(chunks);
}

export async function printEscPosDirect(
  bytes: Uint8Array,
  connectionType: 'bluetooth' | 'usb',
  copies = 1
): Promise<void> {
  const totalCopies = clampCopies(copies);

  if (connectionType === 'bluetooth') {
    if (!activeBluetoothDevice?.gatt?.connected || !activeBluetoothCharacteristic) {
      throw new Error(
        'Printer Bluetooth belum terhubung. Klik "Hubungkan Perangkat Bluetooth/USB" di Setting Printer.'
      );
    }

    const chunkSize = 100;
    for (let copy = 0; copy < totalCopies; copy++) {
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        const slice = bytes.slice(offset, offset + chunkSize);
        if (activeBluetoothCharacteristic.writeValueWithoutResponse) {
          await activeBluetoothCharacteristic.writeValueWithoutResponse(slice);
        } else if (activeBluetoothCharacteristic.writeValueWithResponse) {
          await activeBluetoothCharacteristic.writeValueWithResponse(slice);
        } else if (activeBluetoothCharacteristic.writeValue) {
          await activeBluetoothCharacteristic.writeValue(slice);
        } else {
          throw new Error('Karakteristik Bluetooth tidak mendukung operasi tulis.');
        }
      }
    }
    return;
  }

  if (!activeSerialPort || !activeSerialPort.writable) {
    throw new Error(
      'Printer USB/Serial belum terhubung. Klik "Hubungkan Perangkat Bluetooth/USB" di Setting Printer.'
    );
  }

  const writer = activeSerialPort.writable.getWriter();
  try {
    for (let copy = 0; copy < totalCopies; copy++) {
      await writer.write(bytes);
    }
  } finally {
    writer.releaseLock();
  }
}

// ============================================================================
// Dynamic @media print CSS Injector & Browser Test Print
// ============================================================================

export function buildDynamicPrintCss(paperSize: PrinterPaperSize): string {
  const pageSizeRule =
    paperSize === '58mm'
      ? '58mm auto'
      : paperSize === '80mm'
        ? '80mm auto'
        : 'A4 portrait';
  const containerWidth =
    paperSize === '58mm' ? '58mm' : paperSize === '80mm' ? '80mm' : '190mm';
  const paddingRule = paperSize === 'a4' ? '12mm' : '2mm';

  return `
    @page {
      size: ${pageSizeRule};
      margin: ${paperSize === 'a4' ? '10mm' : '0'};
    }
    @media print {
      body * {
        visibility: hidden !important;
      }
      #printable-receipt,
      #printable-receipt * {
        visibility: visible !important;
      }
      #printable-receipt {
        position: absolute !important;
        left: 0 !important;
        top: 0 !important;
        width: ${containerWidth} !important;
        max-width: ${containerWidth} !important;
        margin: 0 auto !important;
        padding: ${paddingRule} !important;
        background: #ffffff !important;
      }
      #printable-receipt > div {
        width: 100% !important;
        max-width: 100% !important;
        border: none !important;
        box-shadow: none !important;
      }
    }
  `;
}

export function injectDynamicPrintStyles(paperSize: PrinterPaperSize): void {
  if (typeof document === 'undefined') return;
  let styleEl = document.getElementById(DYNAMIC_PRINT_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = DYNAMIC_PRINT_STYLE_ID;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = buildDynamicPrintCss(paperSize);
}

export function runBrowserTestPrint(config: PrinterConfig): void {
  if (typeof document === 'undefined') return;

  const widthCss =
    config.paperSize === '58mm'
      ? '54mm'
      : config.paperSize === '80mm'
        ? '74mm'
        : '185mm';
  const fontSizeCss =
    config.paperSize === '58mm' ? '10px' : config.paperSize === '80mm' ? '12px' : '13px';

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    injectDynamicPrintStyles(config.paperSize);
    window.print();
    return;
  }

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Test Print POS (${config.paperSize})</title>
        <style>
          @page { size: ${config.paperSize === 'a4' ? 'A4 portrait' : `${config.paperSize} auto`}; margin: ${config.paperSize === 'a4' ? '12mm' : '2mm'}; }
          body {
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            width: ${widthCss};
            margin: 0 auto;
            padding: 4px;
            font-size: ${fontSizeCss};
            color: #111827;
          }
          .center { text-align: center; }
          .bold { font-weight: 700; }
          .line { border-top: 1px dashed #6b7280; margin: 6px 0; }
          .row { display: flex; justify-content: space-between; gap: 8px; margin: 2px 0; }
        </style>
      </head>
      <body>
        <div class="center bold">TEST PRINT STRUK POS</div>
        <div class="center">Koperasi / Retail SIMKOP</div>
        <div class="line"></div>
        <div class="row"><span>Koneksi</span><span>${config.connectionType.toUpperCase()}</span></div>
        <div class="row"><span>Kertas</span><span>${config.paperSize.toUpperCase()}</span></div>
        <div class="row"><span>Salinan</span><span>${config.copies}x</span></div>
        <div class="row"><span>Perangkat</span><span>${config.printerName}</span></div>
        <div class="line"></div>
        <div class="row"><span>1 pcs Contoh Produk</span><span>Rp 10.000</span></div>
        <div class="row bold"><span>TOTAL</span><span>Rp 10.000</span></div>
        <div class="line"></div>
        <div class="center">Konfigurasi Printer Perangkat Valid</div>
      </body>
    </html>
  `;

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      }, 1000);
    }
  }, 150);
}
