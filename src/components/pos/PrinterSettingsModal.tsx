import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  Check,
  Monitor,
  Printer,
  Usb,
  X,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import {
  buildEscPosReceiptBytes,
  connectBluetoothPrinter,
  connectUsbSerialPrinter,
  getActiveDirectPrinterStatus,
  getPrinterConfig,
  isWebBluetoothSupported,
  isWebSerialSupported,
  printEscPosDirect,
  runBrowserTestPrint,
  savePrinterConfig,
  type PrinterConfig,
  type PrinterConnectionType,
  type PrinterPaperSize,
} from '../../utils/printerConfig';
import { useFeedback } from '../../context/FeedbackContext';

export interface PrinterSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (config: PrinterConfig) => void;
}

export default function PrinterSettingsModal({
  isOpen,
  onClose,
  onSaved,
}: PrinterSettingsModalProps) {
  const { showToast } = useFeedback();
  const [draft, setDraft] = useState<PrinterConfig>(() => getPrinterConfig());
  const [isConnecting, setIsConnecting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [directStatus, setDirectStatus] = useState(() => getActiveDirectPrinterStatus());

  useEffect(() => {
    if (!isOpen) return;
    setDraft(getPrinterConfig());
    setDirectStatus(getActiveDirectPrinterStatus());
    setStatusNote(null);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const btSupported = isWebBluetoothSupported();
  const serialSupported = isWebSerialSupported();

  const handleSelectConnection = (connectionType: PrinterConnectionType) => {
    setStatusNote(null);
    setDraft((prev) => ({
      ...prev,
      connectionType,
      printerName:
        connectionType === 'browser'
          ? 'Printer Default Sistem (OS)'
          : connectionType === 'bluetooth' && prev.connectionType !== 'bluetooth'
            ? directStatus.bluetoothName || 'Printer Bluetooth ESC/POS'
            : connectionType === 'usb' && prev.connectionType !== 'usb'
              ? 'Printer USB/Serial ESC/POS'
              : prev.printerName,
    }));
  };

  const handleConnectDevice = async () => {
    setIsConnecting(true);
    setStatusNote(null);
    try {
      if (draft.connectionType === 'bluetooth') {
        const result = await connectBluetoothPrinter();
        setDraft((prev) => ({
          ...prev,
          deviceId: result.deviceId,
          printerName: result.printerName,
        }));
        setDirectStatus(getActiveDirectPrinterStatus());
        showToast(`Terhubung ke ${result.printerName}`, 'success');
      } else if (draft.connectionType === 'usb') {
        const result = await connectUsbSerialPrinter();
        setDraft((prev) => ({
          ...prev,
          deviceId: result.deviceId,
          printerName: result.printerName,
        }));
        setDirectStatus(getActiveDirectPrinterStatus());
        showToast(`Terhubung ke ${result.printerName}`, 'success');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Gagal menghubungkan perangkat printer.';
      setStatusNote(msg);
      showToast(msg, 'warning');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleTestPrint = async () => {
    setIsTesting(true);
    setStatusNote(null);
    try {
      if (draft.connectionType === 'bluetooth' || draft.connectionType === 'usb') {
        try {
          const bytes = buildEscPosReceiptBytes(
            {
              storeName: 'TEST PRINT POS SIMKOP',
              address: `Koneksi: ${draft.connectionType.toUpperCase()} | ${draft.paperSize.toUpperCase()}`,
              saleNumber: 'TEST-001',
              dateText: new Date().toLocaleString('id-ID'),
              cashierName: 'Kasir Terminal',
              items: [{ name: 'Contoh Produk Thermal', qty: 1, unit: 'pcs', price: 10000 }],
              subtotal: 10000,
              discount: 0,
              total: 10000,
              paidCash: 10000,
              change: 0,
              footerNotes: 'Konfigurasi Printer Perangkat Berhasil',
            },
            draft.paperSize
          );
          await printEscPosDirect(bytes, draft.connectionType, draft.copies);
          showToast(`Test print ESC/POS (${draft.paperSize}) berhasil dikirim.`, 'success');
          return;
        } catch (directErr: unknown) {
          const msg =
            directErr instanceof Error
              ? directErr.message
              : 'Printer langsung belum terhubung. Membuka dialog Browser Print...';
          setStatusNote(msg);
          showToast(msg, 'warning');
        }
      }

      runBrowserTestPrint(draft);
      showToast(`Dialog Test Print (${draft.paperSize.toUpperCase()}) dibuka.`, 'info');
    } finally {
      setIsTesting(false);
    }
  };

  const handleSave = () => {
    const saved = savePrinterConfig(draft);
    onSaved?.(saved);
    showToast(
      `Setting printer perangkat disimpan (${saved.connectionType.toUpperCase()} • ${saved.paperSize.toUpperCase()}).`,
      'success'
    );
    onClose();
  };

  const connectionOptions: Array<{
    id: PrinterConnectionType;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'browser',
      title: 'Browser / Driver OS',
      subtitle: 'USB, Wi-Fi, LAN via dialog cetak browser',
      icon: <Monitor className="w-5 h-5" />,
    },
    {
      id: 'bluetooth',
      title: 'Bluetooth ESC/POS',
      subtitle: 'Web Bluetooth langsung ke printer thermal',
      icon: <Bluetooth className="w-5 h-5" />,
    },
    {
      id: 'usb',
      title: 'USB / Serial ESC/POS',
      subtitle: 'WebSerial langsung tanpa dialog cetak',
      icon: <Usb className="w-5 h-5" />,
    },
  ];

  const paperOptions: Array<{ id: PrinterPaperSize; label: string; desc: string }> = [
    { id: '58mm', label: '58mm', desc: 'Thermal Mini (32 kolom)' },
    { id: '80mm', label: '80mm', desc: 'Thermal Standar (48 kolom)' },
    { id: 'a4', label: 'A4', desc: 'Faktur / Kertas Besar' },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
      <div className="bg-surface-container-lowest border border-outline-variant rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 bg-primary-container text-surface-container-lowest flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <Printer className="w-5 h-5 text-secondary-fixed" />
            <div>
              <h2 className="text-title-md font-bold">Setting Printer Perangkat</h2>
              <p className="text-xs text-surface-container-lowest/80">
                Konfigurasi tersimpan terpisah di browser perangkat ini
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-surface-container-lowest/80 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Tutup setting printer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto custom-scrollbar flex flex-col gap-5">
          {/* Jenis Koneksi */}
          <div className="flex flex-col gap-2">
            <label className="text-label-md font-semibold text-on-surface-variant">
              Jenis Koneksi Printer
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {connectionOptions.map((opt) => {
                const active = draft.connectionType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectConnection(opt.id)}
                    className={`p-3 rounded-xl border text-left transition-all flex flex-col gap-1.5 cursor-pointer ${
                      active
                        ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20'
                        : 'border-outline-variant bg-surface hover:bg-surface-container-low text-on-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      {opt.icon}
                      {active && <Check className="w-4 h-4 text-primary" />}
                    </div>
                    <div className="text-xs font-bold">{opt.title}</div>
                    <div className="text-[11px] text-on-surface-variant leading-snug">
                      {opt.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Pairing Bluetooth / USB */}
          {(draft.connectionType === 'bluetooth' || draft.connectionType === 'usb') && (
            <div className="p-3.5 rounded-xl bg-surface-container-low border border-outline-variant/60 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-semibold text-on-surface block">
                    Perangkat: {draft.printerName}
                  </span>
                  <span className="text-on-surface-variant">
                    Status:{' '}
                    {(draft.connectionType === 'bluetooth' && directStatus.bluetoothConnected) ||
                    (draft.connectionType === 'usb' && directStatus.usbConnected) ? (
                      <span className="text-emerald-700 font-semibold">Terhubung</span>
                    ) : (
                      <span className="text-amber-700 font-medium">
                        Belum terhubung (akan fallback ke Browser Print jika gagal)
                      </span>
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleConnectDevice}
                  disabled={isConnecting}
                  className="px-3.5 py-2 rounded-lg bg-secondary text-white hover:bg-secondary/90 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
                >
                  {isConnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : draft.connectionType === 'bluetooth' ? (
                    <Bluetooth className="w-3.5 h-3.5" />
                  ) : (
                    <Usb className="w-3.5 h-3.5" />
                  )}
                  <span>Hubungkan Perangkat Bluetooth/USB</span>
                </button>
              </div>

              {((draft.connectionType === 'bluetooth' && !btSupported) ||
                (draft.connectionType === 'usb' && !serialSupported)) && (
                <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Browser ini belum mendukung{' '}
                    {draft.connectionType === 'bluetooth' ? 'Web Bluetooth' : 'WebSerial'}. Gunakan
                    Chrome/Edge desktop atau pilih mode <strong>Browser / Driver OS</strong> sebagai
                    fallback aman.
                  </span>
                </div>
              )}
            </div>
          )}

          {statusNote && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>{statusNote}</span>
            </div>
          )}

          {/* Ukuran Kertas */}
          <div className="flex flex-col gap-2">
            <label className="text-label-md font-semibold text-on-surface-variant">
              Ukuran Kertas Struk
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {paperOptions.map((paper) => {
                const active = draft.paperSize === paper.id;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, paperSize: paper.id }))}
                    className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                      active
                        ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/20'
                        : 'border-outline-variant bg-surface hover:bg-surface-container-low text-on-surface'
                    }`}
                  >
                    <div className="text-sm font-bold font-mono">{paper.label}</div>
                    <div className="text-[11px] text-on-surface-variant mt-0.5">{paper.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Salinan & Auto Print */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface-variant">
                Jumlah Salinan Cetak
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={draft.copies}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(5, Math.trunc(Number(e.target.value) || 1)));
                  setDraft((prev) => ({ ...prev, copies: val }));
                }}
                className="px-3.5 py-2 bg-surface border border-outline-variant rounded-lg text-body-md font-mono font-bold text-primary outline-none focus:border-primary"
              />
            </div>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-outline-variant bg-surface cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-on-surface">
                  Cetak Otomatis (Auto-Print)
                </div>
                <div className="text-[11px] text-on-surface-variant">
                  Langsung cetak saat struk checkout terbuka
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.autoPrint}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, autoPrint: e.target.checked }))
                }
                className="w-4 h-4 accent-primary"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-4 bg-surface border-t border-outline-variant/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleTestPrint}
            disabled={isTesting}
            className="px-4 py-2 rounded-lg border border-primary/40 text-primary hover:bg-primary/10 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60"
          >
            <Printer className="w-4 h-4" />
            <span>Test Print ({draft.paperSize.toUpperCase()})</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-outline-variant text-on-surface-variant hover:bg-surface-container text-xs font-medium transition-colors"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-4 py-2 rounded-lg bg-primary text-on-primary hover:bg-primary/90 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Check className="w-4 h-4" />
              <span>Simpan Pengaturan</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
