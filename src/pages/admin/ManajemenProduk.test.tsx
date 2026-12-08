import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import ManajemenProduk from './ManajemenProduk';

vi.mock('../../components/layout/AdminLayout', () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="admin-layout">{children}</div>
  ),
}));

vi.mock('../../context/FeedbackContext', () => ({
  useFeedback: () => ({
    showToast: vi.fn(),
    showConfirm: vi.fn(),
    showAlert: vi.fn(),
  }),
}));

vi.mock('../../services/koperasiService', () => ({
  addProduk: vi.fn(),
  updateProduk: vi.fn(),
  deleteProduk: vi.fn(),
  getRiwayatStok: vi.fn().mockResolvedValue([]),
  getProductCategories: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../services/productService', () => ({
  bulkSetAllProductMinStock: vi.fn().mockResolvedValue(undefined),
  deleteAllProductsInventory: vi.fn().mockResolvedValue(0),
  fetchAllProductsPaged: vi.fn().mockResolvedValue([]),
  fetchProductsPage: vi.fn().mockResolvedValue({
    products: [],
    total: 0,
    page: 1,
    limit: 10,
    lowStockCount: 0,
    cashierEntryProducts: [],
  }),
  resetAllProductStockToZero: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../lib/exportUtils', () => ({
  exportToExcel: vi.fn(),
  exportToPDF: vi.fn(),
}));

vi.mock('../../services/productExcelService', () => ({
  exportProductTemplate: vi.fn().mockResolvedValue(undefined),
  parseProductUpload: vi.fn(),
  batchUpsertProducts: vi.fn(),
}));

describe('ManajemenProduk Page Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('removes the old trial stock button and renders Set Peringatan Minimum Stok with BellRing icon', () => {
    const html = renderToStaticMarkup(<ManajemenProduk />);

    expect(html).not.toContain('Set Stok = 100 (Uji Coba)');
    expect(html).toContain('Set Peringatan Minimum Stok');
    expect(html).toContain('lucide-bell-ring');
  });

  it('places Set Peringatan Minimum Stok between Template & Import and Reset Inventory', () => {
    const html = renderToStaticMarkup(<ManajemenProduk />);

    const templateIdx = html.indexOf('Template &amp; Import');
    const minStockIdx = html.indexOf('Set Peringatan Minimum Stok');
    const resetIdx = html.indexOf('Reset Inventory');

    expect(templateIdx).toBeGreaterThan(-1);
    expect(minStockIdx).toBeGreaterThan(templateIdx);
    expect(resetIdx).toBeGreaterThan(minStockIdx);
  });
});
