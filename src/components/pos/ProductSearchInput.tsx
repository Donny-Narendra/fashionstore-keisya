import { useState, useEffect, useRef } from 'react';
import { Produk } from '../../services/koperasiService';

interface ProductSearchInputProps {
  products?: Produk[];
  onSelectProduct: (product: {
    barcode: string;
    name: string;
    unit: string;
    price: number;
    stock: number;
    id: string;
    buy_price?: number;
    sku?: string;
  }) => void;
  onOpenCamera: () => void;
  onOpenNewProduct?: (prefillSku?: string) => void;
  searchRef: React.Ref<HTMLInputElement>;
  disabled?: boolean;
}

export default function ProductSearchInput({ products = [], onSelectProduct, onOpenCamera, onOpenNewProduct, searchRef, disabled = false }: ProductSearchInputProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = query.trim();
  const lowerQuery = trimmedQuery.toLowerCase();
  const filtered = trimmedQuery.length > 0
    ? products
        .filter(
          (p) =>
            p.name.toLowerCase().includes(lowerQuery) ||
            p.sku.toLowerCase().includes(lowerQuery)
        )
        .sort((a, b) => {
          const aExact = a.sku.toLowerCase() === lowerQuery ? 0 : 1;
          const bExact = b.sku.toLowerCase() === lowerQuery ? 0 : 1;
          return aExact - bExact;
        })
    : [];
  const visibleResults = filtered.slice(0, 50);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) return;
    
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(prev => (prev < visibleResults.length - 1 ? prev + 1 : prev));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(prev => (prev > 0 ? prev - 1 : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0 && activeIndex < visibleResults.length) {
        handleSelect(visibleResults[activeIndex]);
      } else if (visibleResults.length === 1 || (visibleResults.length > 0 && visibleResults[0].sku.toLowerCase() === lowerQuery)) {
        handleSelect(visibleResults[0]);
      } else if (filtered.length === 0 && trimmedQuery.length > 0 && onOpenNewProduct) {
        onOpenNewProduct(trimmedQuery);
        setQuery('');
        setIsOpen(false);
        setActiveIndex(-1);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  const handleSelect = (product: Produk) => {
    onSelectProduct({ 
      barcode: product.sku, 
      sku: product.sku,
      name: product.name, 
      unit: product.unit, 
      price: product.sell_price, 
      buy_price: product.buy_price,
      stock: product.stock, 
      id: product.id 
    });
    setQuery('');
    setIsOpen(false);
    setActiveIndex(-1);
  };

  return (
    <div className="bg-surface-container-lowest border border-outline-variant/50 rounded-xl p-3 shadow-sm relative" ref={containerRef}>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        <div className="relative flex-1">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-outline">
            <span className="material-symbols-outlined text-[24px]">barcode_scanner</span>
          </div>
          <input
            ref={searchRef}
            disabled={disabled}
            autoComplete="off"
            className={`w-full pl-12 pr-28 py-3 bg-surface border border-outline-variant/80 rounded-lg text-title-md font-title-md text-primary placeholder:text-outline focus:outline-none focus:border-secondary focus:ring-2 focus:ring-secondary/20 transition-all font-mono tracking-tight ${
              disabled ? 'opacity-60 bg-slate-100 cursor-not-allowed select-none' : ''
            }`}
            placeholder={
              disabled 
                ? "Harap buka shift kasir terlebih dahulu untuk memulai transaksi..." 
                : "Scan Barcode EAN-13 atau Ketik SKU / Nama Produk (Tekan Ctrl+K / F2)..."
            }
            value={query}
            onChange={(e) => { 
              if (disabled) return;
              setQuery(e.target.value); 
              setIsOpen(true); 
              setActiveIndex(-1); 
            }}
            onFocus={() => {
              if (!disabled) setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
          />
          <div className="absolute inset-y-0 right-2 flex items-center gap-1.5">
            <span className="px-2 py-1 rounded bg-surface-container text-on-surface-variant text-[11px] font-mono border border-outline-variant/40">ENTER ↵</span>
          </div>
        </div>
        <button 
          type="button"
          disabled={disabled}
          className={`px-4 py-3 bg-surface-container-low hover:bg-surface-container text-primary font-title-sm border border-outline-variant/60 rounded-lg flex items-center justify-center gap-2 transition-colors shrink-0 ${
            disabled ? 'opacity-50 cursor-not-allowed' : ''
          }`} 
          onClick={() => {
            if (!disabled) onOpenCamera();
          }}
        >
          <span className="material-symbols-outlined text-secondary text-[20px]">photo_camera</span>
          <span>Scan Kamera</span>
        </button>
        {onOpenNewProduct && (
          <button
            type="button"
            disabled={disabled}
            className={`px-4 py-3 bg-amber-50 hover:bg-amber-100 text-amber-900 font-title-sm border border-amber-300 rounded-lg flex items-center justify-center gap-1.5 transition-colors shrink-0 ${
              disabled ? 'opacity-50 cursor-not-allowed' : ''
            }`}
            onClick={() => {
              if (!disabled) onOpenNewProduct(trimmedQuery);
            }}
            title="Tambah barang baru darurat yang belum ada di katalog"
          >
            <span className="material-symbols-outlined text-amber-700 text-[20px]">add_box</span>
            <span>+ Input Barang Baru</span>
          </button>
        )}
      </div>

      {isOpen && trimmedQuery.length > 0 && filtered.length === 0 && (
        <div className="absolute left-3 right-3 top-full mt-1.5 bg-surface-container-lowest border border-amber-300 rounded-xl shadow-xl z-20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="material-symbols-outlined text-amber-600 text-[22px] shrink-0 mt-0.5">search_off</span>
            <div>
              <p className="text-title-sm font-semibold text-on-surface">
                Produk &apos;{trimmedQuery}&apos; tidak ditemukan di katalog
              </p>
              <p className="text-body-sm text-on-surface-variant">
                Pastikan barcode/SKU benar atau daftarkan langsung sebagai barang baru darurat.
              </p>
            </div>
          </div>
          {onOpenNewProduct && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (disabled) return;
                onOpenNewProduct(trimmedQuery);
                setQuery('');
                setIsOpen(false);
                setActiveIndex(-1);
              }}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-label-lg font-semibold flex items-center justify-center gap-1.5 shrink-0 transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">add_box</span>
              <span>+ Input Barang Baru</span>
            </button>
          )}
        </div>
      )}

      {isOpen && filtered.length > 0 && (
        <div className="absolute left-3 right-3 top-full mt-1.5 bg-surface-container-lowest border border-outline-variant rounded-xl shadow-xl z-20 overflow-hidden divide-y divide-outline-variant/30">
          <div className="px-3.5 py-1.5 bg-surface-container-low flex justify-between items-center text-label-sm font-label-sm text-on-surface-variant">
            <span>Hasil Pencarian Cepat Produk (Gunakan Panah ↑ ↓ dan Enter)</span>
            <span className="font-mono text-secondary">{filtered.length} Produk</span>
          </div>
          {visibleResults.map((item, idx) => (
            <div 
              key={item.id}
              className={`p-3 cursor-pointer flex items-center justify-between transition-colors ${idx === activeIndex ? 'bg-surface-container-low' : 'hover:bg-surface-container-low/50'}`}
              onClick={() => handleSelect(item)}
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-surface-container flex items-center justify-center text-primary">
                  <span className="material-symbols-outlined text-[20px]">inventory_2</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-body-sm text-outline">{item.sku}</span>
                    <span className="font-title-sm text-title-sm text-on-surface">{item.name}</span>
                  </div>
                  <div className="text-body-sm text-outline">Satuan: {item.unit}</div>
                </div>
              </div>
              <div className="text-right">
                <div className="text-title-md font-bold text-primary font-mono">Rp {item.sell_price?.toLocaleString('id-ID')}</div>
                <div className="text-label-sm text-secondary font-medium">Stok: {item.stock} {item.unit}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}