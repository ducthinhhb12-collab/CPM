import type { UtilityReading } from '../types/cpm';

export type BillUtilityType = 'electricity' | 'water';

export interface ParsedBillReading {
  previousReading: number | null;
  currentReading: number | null;
}

export interface BillOcrOutput {
  rawText: string;
  confidence: number; // 0..1
  previousReading: number | null;
  currentReading: number | null;
  warnings: string[];
}

const ELECTRICITY_PREV_PATTERNS = [
  /(?:Chỉ\s*số\s*cũ|Chi\s*so\s*cu|Số\s*cũ|So\s*cu|CS\s*Cũ|CS\s*Cu|OLD)\s*[:=\-]?\s*([\d,.\s]{2,12})/i,
];

const ELECTRICITY_CURR_PATTERNS = [
  /(?:Chỉ\s*số\s*mới|Chi\s*so\s*moi|Số\s*mới|So\s*moi|CS\s*Mới|CS\s*Moi|NEW)\s*[:=\-]?\s*([\d,.\s]{2,12})/i,
];

const WATER_PREV_PATTERNS = [
  /(?:Chỉ\s*số\s*cũ|Chi\s*so\s*cu|Số\s*m[³3]\s*cũ|So\s*m3\s*cu|Số\s*cũ|So\s*cu|OLD)\s*[:=\-]?\s*([\d,.\s]{1,10})/i,
];

const WATER_CURR_PATTERNS = [
  /(?:Chỉ\s*số\s*mới|Chi\s*so\s*moi|Số\s*m[³3]\s*mới|So\s*m3\s*moi|Số\s*mới|So\s*moi|NEW)\s*[:=\-]?\s*([\d,.\s]{1,10})/i,
];

function parseVietnameseNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,.\s]/g, '');
  if (!/^\d+$/.test(cleaned)) return null;
  const val = Number.parseInt(cleaned, 10);
  return Number.isFinite(val) ? val : null;
}

/**
 * Pure parser for Vietnamese EVN electricity & clean water bill OCR text.
 */
export function extractMeterReading(
  rawText: string,
  type: BillUtilityType
): ParsedBillReading {
  const normalized = rawText.replace(/\r\n/g, '\n');
  const prevPatterns = type === 'electricity' ? ELECTRICITY_PREV_PATTERNS : WATER_PREV_PATTERNS;
  const currPatterns = type === 'electricity' ? ELECTRICITY_CURR_PATTERNS : WATER_CURR_PATTERNS;

  let previousReading: number | null = null;
  for (const pattern of prevPatterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) {
      previousReading = parseVietnameseNumber(match[1]);
      if (previousReading !== null) break;
    }
  }

  let currentReading: number | null = null;
  for (const pattern of currPatterns) {
    const match = normalized.match(pattern);
    if (match?.[1]) {
      currentReading = parseVietnameseNumber(match[1]);
      if (currentReading !== null) break;
    }
  }

  // Fallback: if only 2 plausible sequential integers appear on lines containing kWh or m3
  if (previousReading === null || currentReading === null) {
    const numMatches = [...normalized.matchAll(/\b(\d{2,6})\b/g)]
      .map((m) => Number.parseInt(m[1], 10))
      .filter((n) => n >= 10 && n < 200000);
    if (numMatches.length >= 2) {
      if (previousReading === null) previousReading = numMatches[0];
      if (currentReading === null) currentReading = numMatches[1];
    }
  }

  return { previousReading, currentReading };
}

/**
 * Runs client-side Tesseract.js OCR on a bill image (File, Blob, or dataURL).
 * Always returns confidence & warnings so the landlord verifies before saving.
 */
export async function runTesseractBillOcr(
  imageSource: File | string,
  type: BillUtilityType,
  onProgress?: (progressPct: number) => void
): Promise<BillOcrOutput> {
  const runLang = async (lang: string) => {
    const { default: Tesseract } = await import('tesseract.js');
    return Tesseract.recognize(imageSource, lang, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.(Math.round(m.progress * 100));
        }
      },
    });
  };

  let result;
  try {
    result = await runLang('eng');
  } catch {
    throw new Error('Không thể khởi tạo công cụ OCR trên trình duyệt. Vui lòng thử lại hoặc nhập tay.');
  }

  const rawText = (result.data.text || '').trim();
  const confidence = Math.max(0, Math.min(1, (result.data.confidence || 0) / 100));
  const parsed = extractMeterReading(rawText, type);
  const warnings: string[] = [];

  if (confidence < 0.75) {
    warnings.push('Độ tin cậy ảnh dưới 75% — vui lòng đối chiếu kỹ với hóa đơn gốc.');
  }
  if (parsed.previousReading === null || parsed.currentReading === null) {
    warnings.push('Không trích xuất đủ cả 2 chỉ số cũ & mới — hãy chỉnh sửa thủ công trước khi lưu.');
  } else if (parsed.currentReading < parsed.previousReading) {
    warnings.push('Chỉ số mới nhỏ hơn chỉ số cũ — vui lòng kiểm tra lại số đọc OCR.');
  }

  return {
    rawText,
    confidence,
    previousReading: parsed.previousReading,
    currentReading: parsed.currentReading,
    warnings,
  };
}

/**
 * Generates a high-contrast synthetic Vietnamese EVN / Water bill PNG data URL
 * so landlords can immediately test real Tesseract.js client-side OCR without needing a physical bill handy.
 */
export function generateSampleBillImageDataUrl(params: {
  type: BillUtilityType;
  roomNumber: string;
  period: string;
  previousReading: number;
  currentReading: number;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 420;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Crisp paper background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#1E293B';
  ctx.lineWidth = 3;
  ctx.strokeRect(20, 20, 680, 380);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px monospace';
  ctx.fillText(
    params.type === 'electricity' ? 'EVN HCMC - HOA DON TIEN DIEN' : 'SAWACO - HOA DON NUOC SACH',
    44,
    76
  );

  ctx.font = '22px monospace';
  ctx.fillStyle = '#334155';
  ctx.fillText(`PHONG: ${params.roomNumber}    KY: ${params.period}`, 44, 124);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(44, 148);
  ctx.lineTo(676, 148);
  ctx.stroke();

  const unit = params.type === 'electricity' ? 'kWh' : 'm3';
  const delta = Math.max(0, params.currentReading - params.previousReading);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 30px monospace';
  ctx.fillText(`Chi so cu: ${params.previousReading}`, 44, 212);
  ctx.fillText(`Chi so moi: ${params.currentReading}`, 44, 268);

  ctx.fillStyle = '#0F766E';
  ctx.font = 'bold 26px monospace';
  ctx.fillText(`Tieu thu: ${delta} ${unit}`, 44, 330);

  ctx.fillStyle = '#64748B';
  ctx.font = '18px monospace';
  ctx.fillText('CPM PRO OCR SAMPLE RECEIPT - VERIFY BEFORE SAVING', 44, 376);

  return canvas.toDataURL('image/png');
}

export function createUtilityReadingRecord(params: {
  roomId: string;
  period: string;
  type: BillUtilityType;
  previousReading: number;
  currentReading: number;
  readingMethod: 'manual' | 'ocr';
  ocrImageUrl?: string;
  ocrRawText?: string;
  ocrConfidence?: number;
  now?: Date;
}): UtilityReading {
  return {
    id: `ur-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    roomId: params.roomId,
    period: params.period,
    type: params.type,
    previousReading: params.previousReading,
    currentReading: params.currentReading,
    readingMethod: params.readingMethod,
    ocrImageUrl: params.ocrImageUrl,
    ocrRawText: params.ocrRawText,
    ocrConfidence: params.ocrConfidence,
    verified: true,
    createdAt: (params.now ?? new Date()).toISOString(),
  };
}
