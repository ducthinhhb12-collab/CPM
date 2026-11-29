import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  FileText,
  Lock,
  ScanLine,
  Send,
  Sparkles,
  Upload,
} from 'lucide-react';
import type {
  Invoice,
  InvoiceStatus,
  LandlordSubscription,
  Room,
  Tenant,
  UtilityReading,
} from '../types/cpm';
import { buildInvoiceCalculation, formatVnd } from '../utils/invoiceCalculator';
import { canUseBillOcr, resolveEffectiveSubscription } from '../utils/subscriptionEngine';
import {
  type BillOcrOutput,
  type BillUtilityType,
  createUtilityReadingRecord,
  generateSampleBillImageDataUrl,
  runTesseractBillOcr,
} from '../utils/ocrEngine';
import { paginateItems } from '../utils/tenantIsolation';

interface InvoicesViewProps {
  rooms: Room[];
  tenants: Tenant[];
  invoices: Invoice[];
  subscription: LandlordSubscription;
  utilityReadings: UtilityReading[];
  onCreateInvoice: (
    invoice: Invoice,
    newElecIndex: number,
    newWaterIndex: number,
    readingRecord?: UtilityReading
  ) => void;
  onMarkPaid: (invoiceId: string) => void;
  onSendInvoiceZalo: (invoiceId: string) => void;
  onUpgradePro: () => void;
}

const INVOICE_STATUS_META: Record<InvoiceStatus, { label: string; colorClass: string }> = {
  da_thanh_toan: { label: 'Đã thanh toán', colorClass: 'text-emerald-600 dark:text-emerald-400' },
  chua_thanh_toan: { label: 'Chưa thanh toán', colorClass: 'text-amber-600 dark:text-amber-400' },
  qua_han: { label: 'Quá hạn', colorClass: 'text-rose-600 dark:text-rose-400' },
};

export const InvoicesView: React.FC<InvoicesViewProps> = ({
  rooms,
  tenants,
  invoices,
  subscription,
  utilityReadings,
  onCreateInvoice,
  onMarkPaid,
  onSendInvoiceZalo,
  onUpgradePro,
}) => {
  const occupiedRooms = rooms.filter((r) => r.status === 'da_thue' || r.tenantId);
  const [selectedRoomId, setSelectedRoomId] = useState<string>(occupiedRooms[0]?.id ?? rooms[0]?.id ?? '');
  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) ?? rooms[0];

  const effectiveSub = resolveEffectiveSubscription(subscription);
  const ocrUnlocked = canUseBillOcr(effectiveSub);

  const [entryMode, setEntryMode] = useState<'manual' | 'ocr'>('manual');
  const [period, setPeriod] = useState('2026-12');
  const [dueDate, setDueDate] = useState('2026-12-05');
  const [elecPrevOverride, setElecPrevOverride] = useState<number | null>(null);
  const [waterPrevOverride, setWaterPrevOverride] = useState<number | null>(null);
  const [elecCurr, setElecCurr] = useState<number>((selectedRoom?.lastElectricityIndex ?? 1000) + 120);
  const [waterCurr, setWaterCurr] = useState<number>((selectedRoom?.lastWaterIndex ?? 50) + 8);
  const [lateFee, setLateFee] = useState<number>(0);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'all'>('all');
  const [invoicePage, setInvoicePage] = useState(1);

  // Pro OCR State (Tesseract.js)
  const [ocrType, setOcrType] = useState<BillUtilityType>('electricity');
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [ocrProcessing, setOcrProcessing] = useState<boolean>(false);
  const [ocrOutput, setOcrOutput] = useState<BillOcrOutput | null>(null);
  const [ocrEditPrev, setOcrEditPrev] = useState<string>('');
  const [ocrEditCurr, setOcrEditCurr] = useState<string>('');
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [pendingOcrReading, setPendingOcrReading] = useState<UtilityReading | null>(null);

  const effectiveElecPrev = elecPrevOverride ?? selectedRoom?.lastElectricityIndex ?? 0;
  const effectiveWaterPrev = waterPrevOverride ?? selectedRoom?.lastWaterIndex ?? 0;

  const handleRoomChange = (nextRoomId: string) => {
    setSelectedRoomId(nextRoomId);
    const nextRoom = rooms.find((r) => r.id === nextRoomId);
    if (nextRoom) {
      setElecPrevOverride(null);
      setWaterPrevOverride(null);
      setElecCurr(nextRoom.lastElectricityIndex + 110);
      setWaterCurr(nextRoom.lastWaterIndex + 7);
    }
    setPendingOcrReading(null);
    setFormError(null);
  };

  const runOcrPipeline = async (imageSource: File | string, previewUrl: string) => {
    setOcrPreviewUrl(previewUrl);
    setOcrProcessing(true);
    setOcrProgress(5);
    setOcrError(null);
    setOcrOutput(null);

    try {
      const result = await runTesseractBillOcr(imageSource, ocrType, (pct) => {
        setOcrProgress(Math.max(5, pct));
      });
      setOcrOutput(result);
      const fallbackPrev =
        ocrType === 'electricity'
          ? selectedRoom?.lastElectricityIndex ?? 0
          : selectedRoom?.lastWaterIndex ?? 0;
      setOcrEditPrev(String(result.previousReading ?? fallbackPrev));
      setOcrEditCurr(
        String(result.currentReading ?? fallbackPrev + (ocrType === 'electricity' ? 120 : 8))
      );
    } catch (err) {
      setOcrError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc ảnh hóa đơn. Vui lòng chụp lại rõ nét hơn hoặc nhập tay.'
      );
    } finally {
      setOcrProcessing(false);
    }
  };

  const handleBillFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);
    await runOcrPipeline(file, previewUrl);
    e.target.value = '';
  };

  const handleTestSampleBillOcr = async () => {
    if (!selectedRoom) return;
    const basePrev =
      ocrType === 'electricity' ? selectedRoom.lastElectricityIndex : selectedRoom.lastWaterIndex;
    const sampleCurr = basePrev + (ocrType === 'electricity' ? 148 : 9);
    const sampleDataUrl = generateSampleBillImageDataUrl({
      type: ocrType,
      roomNumber: selectedRoom.roomNumber,
      period,
      previousReading: basePrev,
      currentReading: sampleCurr,
    });
    if (!sampleDataUrl) {
      setOcrError('Trình duyệt không hỗ trợ tạo ảnh hóa đơn mẫu.');
      return;
    }
    await runOcrPipeline(sampleDataUrl, sampleDataUrl);
  };

  const handleConfirmOcrReading = () => {
    if (!selectedRoom || !ocrOutput) return;
    const prevVal = Number(ocrEditPrev);
    const currVal = Number(ocrEditCurr);
    if (!Number.isFinite(prevVal) || !Number.isFinite(currVal) || currVal < prevVal) {
      setOcrError('Chỉ số mới sau xác nhận phải lớn hơn hoặc bằng chỉ số cũ.');
      return;
    }

    if (ocrType === 'electricity') {
      setElecPrevOverride(prevVal);
      setElecCurr(currVal);
    } else {
      setWaterPrevOverride(prevVal);
      setWaterCurr(currVal);
    }

    const record = createUtilityReadingRecord({
      roomId: selectedRoom.id,
      period,
      type: ocrType,
      previousReading: prevVal,
      currentReading: currVal,
      readingMethod: 'ocr',
      ocrImageUrl: ocrPreviewUrl ?? undefined,
      ocrRawText: ocrOutput.rawText,
      ocrConfidence: ocrOutput.confidence,
    });
    setPendingOcrReading(record);
    setOcrError(null);
  };

  const preview = useMemo(() => {
    if (!selectedRoom) return null;
    return buildInvoiceCalculation({
      monthlyRent: selectedRoom.monthlyRent,
      electricityPrev: effectiveElecPrev,
      electricityCurr: elecCurr,
      waterPrev: effectiveWaterPrev,
      waterCurr: waterCurr,
      services: selectedRoom.services,
      lateFee,
    });
  }, [selectedRoom, effectiveElecPrev, elecCurr, effectiveWaterPrev, waterCurr, lateFee]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRoom || !preview) {
      setFormError('Vui lòng thêm phòng trước khi lập hóa đơn.');
      return;
    }
    if (elecCurr < effectiveElecPrev) {
      setFormError('Chỉ số điện mới không thể nhỏ hơn chỉ số kỳ trước.');
      return;
    }
    if (waterCurr < effectiveWaterPrev) {
      setFormError('Chỉ số nước mới không thể nhỏ hơn chỉ số kỳ trước.');
      return;
    }
    if (!/^\d{4}-\d{2}$/.test(period)) {
      setFormError('Kỳ hóa đơn phải theo định dạng YYYY-MM.');
      return;
    }

    const newInvoice: Invoice = {
      id: `inv-${period.replace('-', '')}-${selectedRoom.roomNumber.replace(/[^0-9a-zA-Z]/g, '')}-${Date.now().toString().slice(-4)}`,
      roomId: selectedRoom.id,
      tenantId: selectedRoom.tenantId,
      period,
      electricityPrev: effectiveElecPrev,
      electricityCurr: elecCurr,
      waterPrev: effectiveWaterPrev,
      waterCurr: waterCurr,
      items: preview.items,
      totalAmount: preview.totalAmount,
      paidAmount: 0,
      status: 'chua_thanh_toan',
      dueDate,
      createdAt: new Date().toISOString(),
    };

    const readingRecord =
      pendingOcrReading ??
      createUtilityReadingRecord({
        roomId: selectedRoom.id,
        period,
        type: 'electricity',
        previousReading: effectiveElecPrev,
        currentReading: elecCurr,
        readingMethod: 'manual',
      });

    onCreateInvoice(newInvoice, elecCurr, waterCurr, readingRecord);
    setPendingOcrReading(null);
    setElecPrevOverride(null);
    setWaterPrevOverride(null);
    setFormError(null);
  };

  const visibleInvoices = useMemo(
    () =>
      invoices.filter((inv) => (statusFilter === 'all' ? true : inv.status === statusFilter)),
    [invoices, statusFilter]
  );

  const pagedInvoices = useMemo(
    () => paginateItems(visibleInvoices, invoicePage, 15),
    [visibleInvoices, invoicePage]
  );

  return (
    <div className="h-full overflow-y-auto p-6 bg-slate-50 dark:bg-[#0F172A]">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Utility Meter Reading (Free: Manual | Pro/Business: Tesseract.js OCR) */}
        <section className="lg:col-span-5 rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs p-5 space-y-4">
          <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-slate-700/80 pb-3">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-[#D4A853]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Chốt Điện Nước &amp; Lập Hóa đơn
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {ocrUnlocked
                    ? 'Gói Pro/Business: Hỗ trợ Nhập tay & Chụp hóa đơn OCR tự động'
                    : 'Gói Free (20 phòng): Nhập tay chỉ số điện nước'}
                </p>
              </div>
            </div>
            <span
              className={`text-[11px] font-mono px-2 py-0.5 rounded border whitespace-nowrap ${
                ocrUnlocked
                  ? 'bg-[#D4A853]/14 border-[#D4A853]/40 text-[#7C5B14] dark:text-[#E8C57B]'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
              }`}
            >
              {effectiveSub.planId.toUpperCase()}
            </span>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-xs">
            <button
              type="button"
              onClick={() => setEntryMode('manual')}
              className={`py-2 px-3 rounded-md font-medium transition-colors flex items-center justify-center gap-1.5 ${
                entryMode === 'manual'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Nhập tay (Free)</span>
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('ocr')}
              className={`py-2 px-3 rounded-md font-medium transition-colors flex items-center justify-center gap-1.5 ${
                entryMode === 'ocr'
                  ? 'bg-[#D4A853] text-[#0F172A] font-semibold'
                  : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {ocrUnlocked ? (
                <ScanLine className="w-3.5 h-3.5" />
              ) : (
                <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              )}
              <span>Quét OCR hóa đơn (Pro)</span>
            </button>
          </div>

          {/* Pro OCR Bill Scanner Panel */}
          {entryMode === 'ocr' && (
            <div className="rounded-xl bg-slate-50 dark:bg-[#0F172A] border border-[#D4A853]/40 p-4 space-y-3 text-xs">
              {!ocrUnlocked ? (
                <div className="space-y-3 text-center py-3">
                  <Crown className="w-6 h-6 text-[#D4A853] mx-auto" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Tính năng OCR Hóa đơn dành riêng cho gói Pro &amp; Business
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                      Chụp ảnh hóa đơn điện EVN / nước sạch → Tesseract.js tự động đọc chỉ số cũ &amp; mới, kèm bước xác nhận chống sai sót. Gói Free hỗ trợ nhập tay cho 20 phòng.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onUpgradePro}
                    className="px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold"
                  >
                    Nâng cấp gói Pro (120.000 ₫/tháng · 100+ phòng)
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#D4A853]" />
                      Tesseract.js OCR — Tự động đọc chỉ số
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setOcrType('electricity')}
                        className={`px-2 py-1 rounded text-[11px] font-medium ${
                          ocrType === 'electricity'
                            ? 'bg-[#D4A853]/20 text-[#7C5B14] dark:text-[#F2D08B] border border-[#D4A853]/40'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Hóa đơn Điện
                      </button>
                      <button
                        type="button"
                        onClick={() => setOcrType('water')}
                        className={`px-2 py-1 rounded text-[11px] font-medium ${
                          ocrType === 'water'
                            ? 'bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/40'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Hóa đơn Nước
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <label className="cursor-pointer py-2.5 px-3 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-dashed border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-200 flex items-center justify-center gap-2 transition-colors">
                      <Camera className="w-4 h-4 text-[#D4A853]" />
                      <span>Chụp / Tải ảnh hóa đơn</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => void handleBillFileUpload(e)}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={ocrProcessing || !selectedRoom}
                      onClick={() => void handleTestSampleBillOcr()}
                      className="py-2.5 px-3 rounded-lg bg-[#D4A853]/15 hover:bg-[#D4A853]/25 border border-[#D4A853]/40 text-[#7C5B14] dark:text-[#F2D08B] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Quét ảnh mẫu {ocrType === 'electricity' ? 'EVN' : 'Nước'}</span>
                    </button>
                  </div>

                  {ocrPreviewUrl && (
                    <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 bg-white">
                      <img
                        src={ocrPreviewUrl}
                        alt="Ảnh hóa đơn điện nước cần đọc OCR"
                        className="w-full max-h-36 object-contain"
                      />
                    </div>
                  )}

                  {ocrProcessing && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
                        <span>Đang nhận diện ký tự hóa đơn (Tesseract.js)...</span>
                        <span className="font-mono text-[#9A7422] dark:text-[#D4A853]">{ocrProgress}%</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-[#D4A853] transition-all"
                          style={{ width: `${ocrProgress}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {ocrError && (
                    <p className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{ocrError}</span>
                    </p>
                  )}

                  {ocrOutput && !ocrProcessing && (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-800 dark:text-slate-300 font-medium">
                          Kết quả OCR (Xác nhận trước khi lưu)
                        </span>
                        <span
                          className={`font-mono font-semibold ${
                            ocrOutput.confidence >= 0.75
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          Độ tin cậy: {Math.round(ocrOutput.confidence * 100)}%
                        </span>
                      </div>

                      {ocrOutput.warnings.map((w, idx) => (
                        <p key={idx} className="text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </p>
                      ))}

                      <div className="grid grid-cols-2 gap-2.5">
                        <label className="space-y-1 block">
                          <span className="text-slate-600 dark:text-slate-400">Số cũ (có thể sửa tay)</span>
                          <input
                            type="number"
                            value={ocrEditPrev}
                            onChange={(e) => setOcrEditPrev(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                          />
                        </label>
                        <label className="space-y-1 block">
                          <span className="text-slate-600 dark:text-slate-400">Số mới (có thể sửa tay)</span>
                          <input
                            type="number"
                            value={ocrEditCurr}
                            onChange={(e) => setOcrEditCurr(e.target.value)}
                            className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                          />
                        </label>
                      </div>

                      <details className="text-[11px] text-slate-500 dark:text-slate-400">
                        <summary className="cursor-pointer hover:text-slate-900 dark:hover:text-slate-200">
                          Xem văn bản OCR gốc ({ocrOutput.rawText.length} ký tự)
                        </summary>
                        <pre className="mt-1.5 p-2 rounded bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700 whitespace-pre-wrap font-mono text-[10px] text-slate-700 dark:text-slate-300 max-h-24 overflow-y-auto">
                          {ocrOutput.rawText || '(Không trích xuất được văn bản)'}
                        </pre>
                      </details>

                      <button
                        type="button"
                        onClick={handleConfirmOcrReading}
                        className="w-full py-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/20 hover:bg-emerald-100 dark:hover:bg-emerald-500/30 border border-emerald-200 dark:border-emerald-500/40 text-emerald-700 dark:text-emerald-200 font-semibold flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Xác nhận chỉ số OCR &amp; Áp dụng tính tiền</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {pendingOcrReading && (
            <div className="px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
              <span>
                Đã xác nhận OCR ({pendingOcrReading.type === 'electricity' ? 'Điện' : 'Nước'}):{' '}
                <strong className="font-mono">
                  {pendingOcrReading.previousReading} → {pendingOcrReading.currentReading}
                </strong>
              </span>
              <span className="font-mono text-[11px]">
                {Math.round((pendingOcrReading.ocrConfidence ?? 0.9) * 100)}%
              </span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Chọn phòng</span>
                <select
                  value={selectedRoomId}
                  onChange={(e) => handleRoomChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.roomNumber} — {r.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 block">
                <span className="text-slate-700 dark:text-slate-300">Kỳ hóa đơn (YYYY-MM)</span>
                <input
                  type="text"
                  value={period}
                  onChange={(e) => setPeriod(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                />
              </label>
            </div>

            {selectedRoom && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-slate-700 dark:text-slate-300">
                      Chỉ số điện mới (Cũ:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-200">
                        {effectiveElecPrev}
                      </span>
                      )
                    </span>
                    <input
                      type="number"
                      value={elecCurr}
                      onChange={(e) => setElecCurr(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-slate-700 dark:text-slate-300">
                      Chỉ số nước mới (Cũ:{' '}
                      <span className="font-mono text-slate-900 dark:text-slate-200">
                        {effectiveWaterPrev}
                      </span>
                      )
                    </span>
                    <input
                      type="number"
                      value={waterCurr}
                      onChange={(e) => setWaterCurr(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1 block">
                    <span className="text-slate-700 dark:text-slate-300">Hạn thanh toán</span>
                    <input
                      type="date"
                      value={dueDate}
                      onChange={(e) => setDueDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </label>
                  <label className="space-y-1 block">
                    <span className="text-slate-700 dark:text-slate-300">Phí trễ hạn (₫)</span>
                    <input
                      type="number"
                      min={0}
                      step={50000}
                      value={lateFee}
                      onChange={(e) => setLateFee(Number(e.target.value))}
                      className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </label>
                </div>
              </>
            )}

            {/* Live Breakdown Preview */}
            {preview && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                <p className="text-slate-500 dark:text-slate-400 font-medium">
                  Chi tiết dự tính hóa đơn
                </p>
                <div className="space-y-1.5">
                  {preview.items.map((item, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-slate-700 dark:text-slate-300"
                    >
                      <span>
                        {item.name}{' '}
                        <span className="text-slate-500 font-mono">
                          ({item.quantity} {item.unit})
                        </span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatVnd(item.total)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Tổng cộng
                  </span>
                  <span className="text-base font-mono font-semibold text-[#9A7422] dark:text-[#D4A853] tabular-nums">
                    {formatVnd(preview.totalAmount)}
                  </span>
                </div>
              </div>
            )}

            {formError && <p className="text-rose-600 dark:text-rose-400 text-xs">{formError}</p>}

            <button
              type="submit"
              className="w-full py-2.5 rounded-lg bg-[#D4A853] hover:bg-[#E5B864] text-[#0F172A] font-semibold transition-colors"
            >
              Xuất hóa đơn &amp; Lưu bản ghi chỉ số
            </button>
          </form>
        </section>

        {/* Right: Invoice Ledger Table + Utility Reading Audit Log */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#D4A853]" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Sổ Hóa đơn &amp; Công nợ ({visibleInvoices.length})
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0F172A] border border-slate-200 dark:border-slate-700 text-xs">
                {(
                  [
                    ['all', 'Tất cả'],
                    ['chua_thanh_toan', 'Chưa thu'],
                    ['qua_han', 'Quá hạn'],
                    ['da_thanh_toan', 'Đã thu'],
                  ] as [InvoiceStatus | 'all', string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(key);
                      setInvoicePage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                      statusFilter === key
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-700/80 text-xs text-slate-500 dark:text-slate-400 font-medium bg-slate-50 dark:bg-[#0F172A]/60">
                    <th className="py-3 px-3">Phòng / Kỳ</th>
                    <th className="py-3 px-3">Điện · Nước</th>
                    <th className="py-3 px-3 text-right">Tổng tiền</th>
                    <th className="py-3 px-3">Trạng thái</th>
                    <th className="py-3 px-3 text-right">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs">
                  {pagedInvoices.items.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-slate-400">
                        Chưa có hóa đơn phù hợp trong mục này.
                      </td>
                    </tr>
                  ) : (
                    pagedInvoices.items.map((inv) => {
                      const room = rooms.find((r) => r.id === inv.roomId);
                      const tenant = tenants.find((t) => t.id === inv.tenantId);
                      const meta = INVOICE_STATUS_META[inv.status];
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 px-3">
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {room?.roomNumber ?? inv.roomId} · {inv.period}
                            </div>
                            <div className="text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[130px]">
                              {tenant?.fullName ?? 'Khách lẻ'}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            <div>{inv.electricityCurr - inv.electricityPrev} kWh</div>
                            <div className="text-slate-500">{inv.waterCurr - inv.waterPrev} m³</div>
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatVnd(inv.totalAmount)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <div className={`font-medium ${meta.colorClass}`}>{meta.label}</div>
                            <div className="text-[11px] text-slate-500 font-mono">Hạn: {inv.dueDate}</div>
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {inv.status !== 'da_thanh_toan' && (
                                <button
                                  type="button"
                                  onClick={() => onMarkPaid(inv.id)}
                                  className="px-2.5 py-1 rounded-md bg-emerald-50 dark:bg-emerald-500/15 hover:bg-emerald-100 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-medium flex items-center gap-1 whitespace-nowrap"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Thu tiền</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onSendInvoiceZalo(inv.id)}
                                className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap"
                              >
                                <Send className="w-3 h-3 text-[#D4A853]" />
                                <span>Zalo</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {pagedInvoices.totalPages > 1 && (
              <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="font-mono">
                  Trang {pagedInvoices.page} / {pagedInvoices.totalPages}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={pagedInvoices.page <= 1}
                    onClick={() => setInvoicePage((p) => Math.max(1, p - 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    aria-label="Trang hóa đơn trước"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pagedInvoices.page >= pagedInvoices.totalPages}
                    onClick={() => setInvoicePage((p) => Math.min(pagedInvoices.totalPages, p + 1))}
                    className="p-1 rounded border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                    aria-label="Trang hóa đơn sau"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Utility Readings Audit History (Manual vs OCR) */}
          <section className="rounded-xl bg-white dark:bg-[#1E293B] border border-slate-200 dark:border-slate-700/80 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Lịch sử Ghi chỉ số &amp; Đối chiếu OCR ({utilityReadings.length})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Lưu vết Manual / OCR đã xác nhận
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-700/60 text-xs max-h-[220px] overflow-y-auto">
              {utilityReadings.length === 0 ? (
                <p className="p-6 text-center text-slate-500 dark:text-slate-400">
                  Chưa có bản ghi chỉ số điện nước nào.
                </p>
              ) : (
                utilityReadings.map((ur) => {
                  const rm = rooms.find((r) => r.id === ur.roomId);
                  return (
                    <div key={ur.id} className="px-5 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-slate-900 dark:text-slate-200 font-medium">
                          {rm?.roomNumber ?? ur.roomId} · Kỳ {ur.period} ·{' '}
                          {ur.type === 'electricity' ? 'Điện' : 'Nước'}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          {ur.previousReading} → {ur.currentReading}{' '}
                          {ur.type === 'electricity' ? 'kWh' : 'm³'}
                          {ur.ocrConfidence !== undefined
                            ? ` · Độ tin cậy ${Math.round(ur.ocrConfidence * 100)}%`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[11px] whitespace-nowrap ${
                          ur.readingMethod === 'ocr'
                            ? 'bg-[#D4A853]/15 text-[#7C5B14] dark:text-[#F2D08B]'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {ur.readingMethod === 'ocr' ? 'PRO OCR' : 'MANUAL'}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
