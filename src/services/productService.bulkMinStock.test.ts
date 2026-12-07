import { describe, it, expect, vi, beforeEach } from 'vitest';
import { bulkSetAllProductMinStock } from './productService';
import { apiFetch } from '../lib/apiClient';

vi.mock('../lib/apiClient', () => ({
  apiFetch: vi.fn().mockResolvedValue({ success: true }),
}));

describe('bulkSetAllProductMinStock service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends POST /api/products with bulk_set_min_stock and rounded value', async () => {
    await bulkSetAllProductMinStock(15);

    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        action: 'bulk_set_min_stock',
        min_stock_alert: 15,
      }),
    });
  });

  it('supports 0 and clamps negative input to 0', async () => {
    await bulkSetAllProductMinStock(0);
    expect(apiFetch).toHaveBeenLastCalledWith('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        action: 'bulk_set_min_stock',
        min_stock_alert: 0,
      }),
    });

    await bulkSetAllProductMinStock(-5);
    expect(apiFetch).toHaveBeenLastCalledWith('/api/products', {
      method: 'POST',
      body: JSON.stringify({
        action: 'bulk_set_min_stock',
        min_stock_alert: 0,
      }),
    });
  });
});
