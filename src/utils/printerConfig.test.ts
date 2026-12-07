import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDynamicPrintCss,
  buildEscPosReceiptBytes,
  DEFAULT_PRINTER_CONFIG,
  getPrinterConfig,
  hasSavedPrinterConfig,
  PRINTER_CONFIG_STORAGE_KEY,
  savePrinterConfig,
} from './printerConfig';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('printerConfig utility', () => {
  beforeEach(() => {
    const mockStorage = createMemoryStorage();
    vi.stubGlobal('localStorage', mockStorage);
  });

  it('returns default configuration when localStorage is empty', () => {
    expect(hasSavedPrinterConfig()).toBe(false);
    expect(getPrinterConfig()).toEqual(DEFAULT_PRINTER_CONFIG);
  });

  it('persists per-device printer settings to localStorage and clamps copies between 1 and 5', () => {
    const saved = savePrinterConfig({
      connectionType: 'bluetooth',
      paperSize: '58mm',
      autoPrint: true,
      copies: 12,
      printerName: 'RPP02N-Thermal',
      deviceId: 'bt-01',
    });

    expect(saved).toEqual({
      connectionType: 'bluetooth',
      paperSize: '58mm',
      autoPrint: true,
      copies: 5,
      printerName: 'RPP02N-Thermal',
      deviceId: 'bt-01',
    });
    expect(hasSavedPrinterConfig()).toBe(true);
    expect(getPrinterConfig()).toEqual(saved);
    expect(localStorage.getItem(PRINTER_CONFIG_STORAGE_KEY)).toContain('"paperSize":"58mm"');
  });

  it('generates ESC/POS bytes formatted for 58mm (32-col) and 80mm (48-col) paper sizes', () => {
    const payload = {
      storeName: 'Koperasi SIMKOP',
      address: 'Jl. Merdeka No. 10',
      phone: '08123456789',
      saleNumber: 'POS-001',
      dateText: '07/12/2026 13:45',
      cashierName: 'Kasir A',
      items: [{ name: 'Teh Botol Sosro', qty: 2, unit: 'pcs', price: 5000 }],
      subtotal: 10000,
      discount: 0,
      total: 10000,
      paidCash: 10000,
      change: 0,
    };

    const bytes58 = buildEscPosReceiptBytes(payload, '58mm');
    const bytes80 = buildEscPosReceiptBytes(payload, '80mm');
    const text58 = new TextDecoder().decode(bytes58);
    const text80 = new TextDecoder().decode(bytes80);

    // Starts with ESC @ (0x1b, 0x40)
    expect(bytes58[0]).toBe(0x1b);
    expect(bytes58[1]).toBe(0x40);
    // 58mm uses 32-dash separator; 80mm uses 48-dash separator
    expect(text58).toContain('-'.repeat(32));
    expect(text58).not.toContain('-'.repeat(48));
    expect(text80).toContain('-'.repeat(48));
    expect(text80).toContain('Teh Botol Sosro');
  });

  it('builds dynamic @media print CSS for 58mm, 80mm, and a4', () => {
    expect(buildDynamicPrintCss('58mm')).toContain('size: 58mm auto;');
    expect(buildDynamicPrintCss('80mm')).toContain('size: 80mm auto;');
    expect(buildDynamicPrintCss('a4')).toContain('size: A4 portrait;');
  });
});
