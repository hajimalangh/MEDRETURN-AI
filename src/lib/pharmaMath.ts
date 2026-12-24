import type { MedicineBatch, WasteClass } from "../types/pharma";

// Universal gas constant R in kJ / (mol · K)
export const GAS_CONSTANT_KJ = 0.008314462618;

export function daysUntilDate(isoDate: string, simulatedOffsetDays = 0): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const target = new Date(isoDate + "T00:00:00");
  const diffMs = target.getTime() - now.getTime();
  return Math.round(diffMs / 86_400_000) - simulatedOffsetDays;
}

/**
 * Arrhenius acceleration factor relative to labeled reference temperature:
 * AF = exp((Ea / R) * (1 / T_ref - 1 / T_obs))
 *
 * REAL mathematical formula from chemical kinetics.
 * NOTE: Individual API Ea values in the demo dataset are illustrative reference estimates,
 * not product-specific validated stability dossier values.
 */
export function arrheniusAccelerationFactor(
  activationEnergyKjMol: number,
  referenceTempC: number,
  observedTempC: number
): number {
  const tRefK = referenceTempC + 273.15;
  const tObsK = observedTempC + 273.15;
  const exponent = (activationEnergyKjMol / GAS_CONSTANT_KJ) * (1 / tRefK - 1 / tObsK);
  const clampedExponent = Math.max(-6, Math.min(8, exponent));
  return Math.exp(clampedExponent);
}

/**
 * Effective days of shelf-life consumed during a thermal excursion.
 */
export function effectiveExcursionDaysLost(batch: MedicineBatch): number {
  if (batch.excursionHours <= 0 || batch.maxObservedTempC <= batch.recommendedTempC + 1) {
    return 0;
  }
  const af = arrheniusAccelerationFactor(
    batch.activationEnergyKjMol,
    batch.recommendedTempC,
    batch.maxObservedTempC
  );
  const excessFactor = Math.max(0, af - 1);
  return (batch.excursionHours / 24) * excessFactor;
}

/**
 * First-order degradation simulation:
 * C(t) = C0 * exp(-k(T) * t)
 * Calibrated from reference t90 (days to reach 90% potency at recommended temperature).
 */
export function simulateFirstOrderPotency(params: {
  initialPotencyPct: number;
  referenceTempC: number;
  storageTempC: number;
  activationEnergyKjMol: number;
  humidityRh: number;
  referenceT90Days: number;
  excursionHours?: number;
  excursionTempC?: number;
  durationDays: number;
  steps?: number;
}): Array<{
  day: number;
  month: number;
  recommendedPct: number;
  currentPct: number;
  acceleratedIchPct: number;
}> {
  const {
    initialPotencyPct,
    referenceTempC,
    storageTempC,
    activationEnergyKjMol,
    humidityRh,
    referenceT90Days,
    excursionHours = 0,
    excursionTempC = storageTempC,
    durationDays,
    steps = 24,
  } = params;

  // At reference temperature and 50% RH: C(t90) = 0.90 * C0 => k_ref = -ln(0.9) / t90
  const kRef = -Math.log(0.9) / Math.max(1, referenceT90Days);

  // Humidity multiplier (illustrative moisture-assisted hydrolysis factor normalized at 50% RH)
  const humidityFactor = 1 + Math.max(0, (humidityRh - 50) / 100) * 0.65;

  const afCurrent = arrheniusAccelerationFactor(
    activationEnergyKjMol,
    referenceTempC,
    storageTempC
  );
  const kCurrent = kRef * afCurrent * humidityFactor;

  // ICH Q1A(R2) accelerated condition: 40°C / 75% RH
  const afIch = arrheniusAccelerationFactor(activationEnergyKjMol, referenceTempC, 40);
  const kIch = kRef * afIch * (1 + (75 - 50) / 100 * 0.65);

  // Excursion penalty at t = 0+
  const excursionDays = excursionHours / 24;
  const afExcursion = arrheniusAccelerationFactor(
    activationEnergyKjMol,
    referenceTempC,
    excursionTempC
  );
  const excursionPotencyFactor =
    excursionHours > 0 ? Math.exp(-kRef * afExcursion * excursionDays) : 1;

  const points = [];
  for (let i = 0; i <= steps; i++) {
    const day = Math.round((durationDays / steps) * i);
    const recommendedPct = Number((initialPotencyPct * Math.exp(-kRef * day)).toFixed(2));
    const currentPct = Number(
      (initialPotencyPct * excursionPotencyFactor * Math.exp(-kCurrent * day)).toFixed(2)
    );
    const acceleratedIchPct = Number((initialPotencyPct * Math.exp(-kIch * day)).toFixed(2));
    points.push({
      day,
      month: Number((day / 30.4375).toFixed(1)),
      recommendedPct: Math.max(0, recommendedPct),
      currentPct: Math.max(0, currentPct),
      acceleratedIchPct: Math.max(0, acceleratedIchPct),
    });
  }

  return points;
}

export function computePredictedT90Days(
  referenceT90Days: number,
  referenceTempC: number,
  storageTempC: number,
  activationEnergyKjMol: number,
  humidityRh: number
): number {
  const kRef = -Math.log(0.9) / Math.max(1, referenceT90Days);
  const af = arrheniusAccelerationFactor(activationEnergyKjMol, referenceTempC, storageTempC);
  const humidityFactor = 1 + Math.max(0, (humidityRh - 50) / 100) * 0.65;
  const kEff = kRef * af * humidityFactor;
  return Math.max(1, Math.round(-Math.log(0.9) / kEff));
}

export interface BatchRiskMetrics {
  daysToExpiry: number;
  excursionDaysLost: number;
  effectiveDaysRemaining: number;
  stockCoverDays: number;
  surplusUnitsAtRisk: number;
  valueAtRiskUsd: number;
  totalValueUsd: number;
  expectedCreditUsd: number;
  disposalCostEstimateUsd: number;
  riskScore: number; // 0-100 deterministic composite risk index
  riskTier: "SAFE" | "WATCH" | "HIGH" | "CRITICAL" | "EXPIRED";
  recommendedAction: "DISPENSE_FEFO" | "TRANSFER_REALLOCATE" | "INITIATE_RMA" | "QUARANTINE_DISPOSE";
}

export function evaluateBatchRisk(batch: MedicineBatch, simulatedOffsetDays = 0): BatchRiskMetrics {
  const daysToExpiry = daysUntilDate(batch.expiryDate, simulatedOffsetDays);
  const excursionDaysLost = effectiveExcursionDaysLost(batch);
  const effectiveDaysRemaining = Math.round(daysToExpiry - excursionDaysLost);

  const dailyDemand = Math.max(0.1, batch.monthlyDemandUnits / 30);
  const stockCoverDays = Math.round(batch.quantityUnits / dailyDemand);

  const consumableBeforeExpiry = Math.max(0, Math.floor(dailyDemand * Math.max(0, effectiveDaysRemaining)));
  const surplusUnitsAtRisk =
    effectiveDaysRemaining <= 0
      ? batch.quantityUnits
      : Math.max(0, batch.quantityUnits - consumableBeforeExpiry);

  const totalValueUsd = batch.quantityUnits * batch.unitCostUsd;
  const valueAtRiskUsd = surplusUnitsAtRisk * batch.unitCostUsd;
  const expectedCreditUsd =
    daysToExpiry >= -batch.creditWindowDaysBeforeExpiry
      ? surplusUnitsAtRisk * batch.unitCostUsd * (batch.creditRecoveryPct / 100)
      : 0;

  const costPerUnitDisposal =
    batch.wasteClass === "cytotoxic_hazardous"
      ? 2.8
      : batch.wasteClass === "controlled_substance"
      ? 3.5
      : batch.wasteClass === "biologic_sharps"
      ? 2.1
      : 0.45;
  const disposalCostEstimateUsd = surplusUnitsAtRisk * costPerUnitDisposal;

  // Transparent weighted expiry risk index (0-100)
  let expiryFactor = 0;
  if (effectiveDaysRemaining <= 0) expiryFactor = 60;
  else if (effectiveDaysRemaining <= 30) expiryFactor = 52;
  else if (effectiveDaysRemaining <= 60) expiryFactor = 40;
  else if (effectiveDaysRemaining <= 90) expiryFactor = 28;
  else if (effectiveDaysRemaining <= 180) expiryFactor = 14;
  else expiryFactor = 4;

  const surplusRatio = batch.quantityUnits > 0 ? surplusUnitsAtRisk / batch.quantityUnits : 0;
  const overstockFactor = Math.round(surplusRatio * 25);
  const thermalFactor = Math.min(15, Math.round(excursionDaysLost / 2));

  const riskScore = Math.min(100, expiryFactor + overstockFactor + thermalFactor);

  let riskTier: BatchRiskMetrics["riskTier"] = "SAFE";
  let recommendedAction: BatchRiskMetrics["recommendedAction"] = "DISPENSE_FEFO";

  if (daysToExpiry <= 0 || batch.status === "expired" || batch.status === "disposed") {
    riskTier = "EXPIRED";
    recommendedAction = "QUARANTINE_DISPOSE";
  } else if (riskScore >= 70 || effectiveDaysRemaining <= 30) {
    riskTier = "CRITICAL";
    recommendedAction = "INITIATE_RMA";
  } else if (riskScore >= 45 || effectiveDaysRemaining <= 90) {
    riskTier = "HIGH";
    recommendedAction = surplusRatio > 0.35 ? "INITIATE_RMA" : "TRANSFER_REALLOCATE";
  } else if (riskScore >= 25 || effectiveDaysRemaining <= 150) {
    riskTier = "WATCH";
    recommendedAction = "TRANSFER_REALLOCATE";
  }

  return {
    daysToExpiry,
    excursionDaysLost: Number(excursionDaysLost.toFixed(1)),
    effectiveDaysRemaining,
    stockCoverDays,
    surplusUnitsAtRisk,
    valueAtRiskUsd,
    totalValueUsd,
    expectedCreditUsd,
    disposalCostEstimateUsd,
    riskScore,
    riskTier,
    recommendedAction,
  };
}

export function getWasteClassMeta(wasteClass: WasteClass): {
  label: string;
  binColor: string;
  method: string;
  kilnTempC: number;
  regulation: string;
} {
  switch (wasteClass) {
    case "cytotoxic_hazardous":
      return {
        label: "Cytotoxic / Hazardous",
        binColor: "Yellow (Biohazard)",
        method: "High-temp rotary kiln incineration",
        kilnTempC: 1100,
        regulation: "WHO Safe Disposal / BMW Yellow Category",
      };
    case "controlled_substance":
      return {
        label: "Controlled Substance",
        binColor: "Locked Vault (Witnessed)",
        method: "Non-retrievable chemical rendering + witnessed incineration",
        kilnTempC: 1050,
        regulation: "DEA / Narcotic Control Witnessed Destruction",
      };
    case "biologic_sharps":
      return {
        label: "Biologic / Injectable",
        binColor: "Red / White Translucent",
        method: "Autoclave sterilization + thermal incineration",
        kilnTempC: 950,
        regulation: "WHO Biologics Inertization / BMW Protocol",
      };
    case "non_hazardous_solid":
    default:
      return {
        label: "Non-Hazardous Solid",
        binColor: "Blue / Segregated Carton",
        method: "Encapsulation or controlled incineration",
        kilnTempC: 850,
        regulation: "WHO Unwanted Pharmaceuticals Guideline",
      };
  }
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: amount >= 1000 ? 0 : 2,
  }).format(amount);
}

export function getZoneLabel(zone: MedicineBatch["storageZone"]): string {
  switch (zone) {
    case "ambient_a":
      return "Ambient Rack A (15–25 °C)";
    case "ambient_b":
      return "Ambient Rack B (15–25 °C)";
    case "cold_chain":
      return "Cold-Chain Vault (2–8 °C)";
    case "quarantine":
      return "Quarantine & Returns Bay";
    case "disposal":
      return "Authorized Disposal Zone";
  }
}
