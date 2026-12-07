import React, { useEffect, useRef, useState } from 'react';
import { PackagePlus, AlertCircle, Info, X, Loader2, Check } from 'lucide-react';
import type { Produk } from '../../services/koperasiService';
import { createCashierEmergencyProduct } from '../../services/productService';

export interface CashierNewProductModalProps {
  isOpen: boolean;
  initialSku?: string;
  onClose: () => void;
  onCreated: (product: Produk) => void;
}

export default function CashierNewProductModal({
  isOpen,
  initialSku = '',
  onClose,
  onCreated,
}: CashierNewProductModalProps) {
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [sellPrice, setSellPrice] = useState('');
  const [initialStock, setInitialStock] = useState('1');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const skuInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const cleanInitial = String(initialSku || '').trim();
    setSku(cleanInitial);
    setName('');
    setUnit('pcs');
    setSellPrice('');
    setInitialStock('1');
    setIsSaving(false);
    setErrorMsg(null);

    const timer = setTimeout(() => {
      if (cleanInitial) {
        nameInputRef.current?.focus();
      } else {
        skuInputRef.current?.focus();
      }
    }, 50);

    return () => clearTimeout(timer);
  }, [isOpen, initialSku]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const cleanSku = sku.trim();
    const cleanName = name.trim();
    const cleanUnit = unit.trim() || 'pcs';
    const parsedPrice = sellPrice.trim() === '' ? NaN : Number(sellPrice);
    const parsedStock = initialStock.trim() === '' ? NaN : Number(initialStock);

    if (!cleanSku) {
      setErrorMsg('Barcode / SKU wajib diisi.');
      skuInputRef.current?.focus();
      return;
    }

    if (!cleanName) {
      setErrorMsg('Nama Barang wajib diisi.');
      nameInputRef.current?.focus();
      return;
    }

    if (!Number.isFinite(parsedPrice) || parsedPrice < 0 || parsedPrice > 100000000) {
      setErrorMsg('Harga Jual harus diisi antara Rp 0 hingga Rp 100.000.000.');
      return;
    }

    if (
      !Number.isFinite(parsedStock) ||
      !Number.isInteger(parsedStock) ||
      parsedStock < 1 ||
      parsedStock > 100000
    ) {
      setErrorMsg('Jumlah Awal di Rak wajib bilangan bulat minimal 1 (maksimal 100.000).');
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);

    try {
      const created = await createCashierEmergencyProduct({
        sku: cleanSku,
        name: cleanName,
        unit: cleanUnit,
        sell_price: parsedPrice,
        initial_stock: parsedStock,
      });

      setSku('');
      setName('');
      setUnit('pcs');
      setSellPrice('');
      setInitialStock('1');
      onCreated(created);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Gagal mendaftarkan barang baru. Periksa kembali input.';
      setErrorMsg(msg);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-150">
        <div className="px-5 py-4 bg-surface-container-low border-b border-outline-variant/40 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-title-md font-bold text-primary">
                Input Barang Baru (Darurat Kasir)
              </h2>
              <p className="text-body-sm text-on-surface-variant">
                Barang otomatis masuk keranjang (1 unit) &amp; tercatat untuk verifikasi Admin
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="p-1.5 rounded-lg text-outline hover:text-on-surface hover:bg-surface-container transition-colors disabled:opacity-50"
            aria-label="Tutup modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-900 text-xs leading-relaxed">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>
              Harga beli diset sementara Rp 0. Admin akan otomatis menerima notifikasi di Katalog
              Produk untuk melengkapi harga beli &amp; verifikasi harga jual.
            </span>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-error-container/40 border border-error/40 text-error text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface-variant">
                Barcode / SKU <span className="text-error">*</span>
              </label>
              <input
                ref={skuInputRef}
                type="text"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Scan atau ketik kode barcode..."
                className="px-3.5 py-2.5 bg-surface border border-outline-variant rounded-lg text-body-md font-mono text-primary focus:border-secondary focus:ring-2 focus:ring-secondary/20 outline-none"
                required
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface-variant">
                Satuan <span className="text-error">*</span>
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="pcs, dus, botol, kg..."
                className="px-3.5 py-2.5 bg-surface border border-outline-variant rounded-lg text-body-md text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary/20 outline-none"
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-label-md font-semibold text-on-surface-variant">
              Nama Barang <span className="text-error">*</span>
            </label>
            <input
              ref={nameInputRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Contoh: Teh Botol Sosro 450ml"
              className="px-3.5 py-2.5 bg-surface border border-outline-variant rounded-lg text-body-md text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary/20 outline-none"
              required
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface-variant">
                Harga Jual (Rp) <span className="text-error">*</span>
              </label>
              <input
                type="number"
                min={0}
                max={100000000}
                step={1}
                value={sellPrice}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '') {
                    setSellPrice('');
                    return;
                  }
                  const num = Number(val);
                  if (val.length > 9 || num > 100000000) {
                    setSellPrice('100000000');
                    return;
                  }
                  setSellPrice(num < 0 ? '0' : val);
                }}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Contoh: 5000"
                className="px-3.5 py-2.5 bg-surface border border-outline-variant rounded-lg text-body-md font-mono font-semibold text-primary focus:border-secondary focus:ring-2 focus:ring-secondary/20 outline-none"
                required
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface-variant">
                Jumlah Awal di Rak <span className="text-error">*</span>
              </label>
              <input
                type="number"
                min={1}
                max={100000}
                step={1}
                value={initialStock}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '') {
                    setInitialStock('');
                    return;
                  }
                  const num = Math.trunc(Number(val));
                  if (num > 100000) {
                    setInitialStock('100000');
                    return;
                  }
                  setInitialStock(num < 1 ? '1' : String(num));
                }}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Minimal 1"
                className="px-3.5 py-2.5 bg-surface border border-outline-variant rounded-lg text-body-md font-mono font-semibold text-primary focus:border-secondary focus:ring-2 focus:ring-secondary/20 outline-none"
                required
              />
            </div>
          </div>

          <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
            Stok awal hanya diisi saat pendaftaran pertama. Kasir tidak dapat mengubah stok
            setelah tersimpan.
          </p>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-outline-variant/30">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-lg border border-outline-variant text-on-surface-variant hover:bg-surface-container text-label-lg font-medium transition-colors disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-4 py-2.5 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-label-lg font-semibold flex items-center gap-2 transition-colors disabled:opacity-60"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Menyimpan...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>Simpan &amp; Masukkan Keranjang</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
