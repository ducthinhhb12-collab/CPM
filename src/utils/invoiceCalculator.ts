import type { InvoiceLineItem, RoomServiceFee } from '../types/cpm';

export interface ElectricityTier {
  limitKwh: number; // max kWh in this tier (Infinity for final tier)
  rate: number; // VND per kWh
}

export const DEFAULT_ELECTRICITY_TIERS: ElectricityTier[] = [
  { limitKwh: 50, rate: 2500 },
  { limitKwh: 100, rate: 3200 },
  { limitKwh: Infinity, rate: 3800 },
];

export const DEFAULT_WATER_RATE = 22000; // VND per m3

export interface ElectricityBreakdown {
  kWh: number;
  total: number;
  effectiveRate: number;
}

export function calculateTieredElectricity(
  currentIndex: number,
  previousIndex: number,
  tiers: ElectricityTier[] = DEFAULT_ELECTRICITY_TIERS
): ElectricityBreakdown {
  const kWh = Math.max(0, Math.round(currentIndex - previousIndex));
  if (kWh === 0) {
    return { kWh: 0, total: 0, effectiveRate: tiers[0]?.rate ?? 0 };
  }

  let remaining = kWh;
  let total = 0;

  for (const tier of tiers) {
    if (remaining <= 0) break;
    const slice = Math.min(remaining, tier.limitKwh);
    total += slice * tier.rate;
    remaining -= slice;
  }

  return {
    kWh,
    total: Math.round(total),
    effectiveRate: Math.round(total / kWh),
  };
}

export interface WaterBreakdown {
  m3: number;
  rate: number;
  total: number;
}

export function calculateWaterCost(
  currentIndex: number,
  previousIndex: number,
  unitRate: number = DEFAULT_WATER_RATE
): WaterBreakdown {
  const m3 = Math.max(0, Math.round(currentIndex - previousIndex));
  return {
    m3,
    rate: unitRate,
    total: m3 * unitRate,
  };
}

export interface InvoiceCalculationInput {
  monthlyRent: number;
  electricityPrev: number;
  electricityCurr: number;
  waterPrev: number;
  waterCurr: number;
  services: RoomServiceFee[];
  waterRate?: number;
  lateFee?: number;
}

export interface InvoiceCalculationResult {
  items: InvoiceLineItem[];
  totalAmount: number;
  electricityKwh: number;
  waterM3: number;
}

export function buildInvoiceCalculation(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const elec = calculateTieredElectricity(input.electricityCurr, input.electricityPrev);
  const water = calculateWaterCost(input.waterCurr, input.waterPrev, input.waterRate);

  const items: InvoiceLineItem[] = [
    {
      name: 'Tiền phòng',
      quantity: 1,
      unit: 'tháng',
      unitPrice: input.monthlyRent,
      total: input.monthlyRent,
    },
    {
      name: 'Tiền điện (bậc thang)',
      quantity: elec.kWh,
      unit: 'kWh',
      unitPrice: elec.effectiveRate,
      total: elec.total,
      notes: `${input.electricityPrev} → ${input.electricityCurr}`,
    },
    {
      name: 'Tiền nước sạch',
      quantity: water.m3,
      unit: 'm³',
      unitPrice: water.rate,
      total: water.total,
      notes: `${input.waterPrev} → ${input.waterCurr}`,
    },
    ...input.services.map((svc) => ({
      name: svc.name,
      quantity: 1,
      unit: 'gói',
      unitPrice: svc.price,
      total: svc.price,
    })),
  ];

  if (input.lateFee && input.lateFee > 0) {
    items.push({
      name: 'Phí thanh toán trễ hạn',
      quantity: 1,
      unit: 'lần',
      unitPrice: input.lateFee,
      total: input.lateFee,
    });
  }

  const totalAmount = items.reduce((sum, item) => sum + item.total, 0);

  return {
    items,
    totalAmount,
    electricityKwh: elec.kWh,
    waterM3: water.m3,
  };
}

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' ₫';
}
