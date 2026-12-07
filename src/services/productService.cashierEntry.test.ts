import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../lib/apiClient';
import { createCashierEmergencyProduct } from './productService';

vi.mock('../lib/apiClient', () => ({
  apiFetch: vi.fn(),
}));

describe('createCashierEmergencyProduct service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends POST /api/products with buy_price=0, is_cashier_entry=true, and stock=initial_stock', async () => {
    const mockCreated = {
      id: 'prod-123',
      sku: '8991002100011',
      name: 'Teh Botol Sosro 450ml',
      unit: 'botol',
      buy_price: 0,
      sell_price: 5500,
      stock: 12,
      min_stock_alert: 5,
      is_active: true,
      is_cashier_entry: true,
      cashier_initial_stock: 12,
    };

    vi.mocked(apiFetch).mockResolvedValueOnce({ product: mockCreated });

    const result = await createCashierEmergencyProduct({
      sku: ' 8991002100011 ',
      name: ' Teh Botol Sosro 450ml ',
      unit: ' botol ',
      sell_price: 5500,
      initial_stock: 12,
      note: 'Barang baru datang dari supplier',
    });

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        sku: '8991002100011',
        name: 'Teh Botol Sosro 450ml',
        unit: 'botol',
        buy_price: 0,
        sell_price: 5500,
        stock: 12,
        initial_stock: 12,
        min_stock_alert: 5,
        is_active: true,
        is_cashier_entry: true,
        cashier_entry_note: 'Barang baru datang dari supplier',
      }),
    });
    expect(result).toEqual(mockCreated);
  });

  it('rejects initial_stock < 1', async () => {
    await expect(
      createCashierEmergencyProduct({
        sku: '8991002100011',
        name: 'Produk Test',
        unit: 'pcs',
        sell_price: 5000,
        initial_stock: 0,
      })
    ).rejects.toThrow(/minimal 1 unit/i);

    expect(apiFetch).not.toHaveBeenCalled();
  });

  it('rejects empty SKU or empty product name', async () => {
    await expect(
      createCashierEmergencyProduct({
        sku: '   ',
        name: 'Produk Test',
        unit: 'pcs',
        sell_price: 5000,
        initial_stock: 5,
      })
    ).rejects.toThrow(/wajib diisi/i);

    await expect(
      createCashierEmergencyProduct({
        sku: 'SKU-001',
        name: '   ',
        unit: 'pcs',
        sell_price: 5000,
        initial_stock: 5,
      })
    ).rejects.toThrow(/wajib diisi/i);

    expect(apiFetch).not.toHaveBeenCalled();
  });
});
