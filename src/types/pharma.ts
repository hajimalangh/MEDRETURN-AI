export type StorageZone =
  | "ambient_a"
  | "ambient_b"
  | "cold_chain"
  | "quarantine"
  | "disposal";

export type BatchStatus =
  | "active"
  | "near_expiry"
  | "expired"
  | "quarantined"
  | "returned"
  | "disposed";

export type WasteClass =
  | "non_hazardous_solid"
  | "cytotoxic_hazardous"
  | "controlled_substance"
  | "biologic_sharps";

export type DrugCategory =
  | "Antibiotic"
  | "Biologic / Cold-Chain"
  | "Analgesic"
  | "Cardiovascular"
  | "Antidiabetic"
  | "Oncology / Cytotoxic"
  | "Controlled Analgesic";

export interface MedicineBatch {
  id: string;
  drugName: string;
  apiName: string; // generic name for PubChem lookup
  ndc: string;
  batchNumber: string;
  manufacturer: string;
  category: DrugCategory;
  dosageForm: string;
  strength: string;
  storageZone: StorageZone;
  recommendedTempC: number;
  maxObservedTempC: number;
  excursionHours: number;
  activationEnergyKjMol: number; // Ea reference range for illustrative Arrhenius model
  quantityUnits: number;
  unitCostUsd: number;
  monthlyDemandUnits: number;
  expiryDate: string; // ISO YYYY-MM-DD
  manufacturedDate: string;
  creditWindowDaysBeforeExpiry: number;
  creditRecoveryPct: number; // e.g., 75% manufacturer credit
  wasteClass: WasteClass;
  status: BatchStatus;
  rackSlot: {
    bay: number;
    shelf: number;
    slot: number;
  };
  notes?: string;
}

export type ReturnStage =
  | "requested"
  | "pharmacist_verified"
  | "qa_approved"
  | "in_transit"
  | "manufacturer_received"
  | "credit_settled"
  | "rejected";

export type ReturnReason =
  | "near_expiry"
  | "expired"
  | "recall"
  | "temperature_excursion"
  | "packaging_damage";

export interface ReturnOrder {
  id: string;
  rmaNumber: string;
  batchId: string;
  drugName: string;
  batchNumber: string;
  manufacturer: string;
  quantityUnits: number;
  estimatedCreditUsd: number;
  reason: ReturnReason;
  stage: ReturnStage;
  carrier: string;
  trackingCode: string;
  createdAt: string;
  updatedAt: string;
  approvedBy?: string;
  notes: string;
}

export type DisposalStage =
  | "segregated"
  | "manifest_signed"
  | "in_transit_tsdf"
  | "destroyed_certified";

export interface DisposalManifest {
  id: string;
  manifestNumber: string;
  batchId: string;
  drugName: string;
  batchNumber: string;
  wasteClass: WasteClass;
  quantityUnits: number;
  weightKg: number;
  facilityName: string;
  destructionMethod: string;
  kilnTempC: number;
  estimatedCostUsd: number;
  stage: DisposalStage;
  witnessName: string;
  createdAt: string;
  certifiedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  entityType: "batch" | "return" | "disposal" | "ai_agent" | "simulation";
  entityId: string;
  details: string;
}

export type UserRole =
  | "Chief Pharmacist"
  | "QA Manager"
  | "Logistics Coordinator"
  | "Regulatory Officer"
  | "B.Pharm Student";

export interface AgentResult {
  headline: string;
  riskLevel: "LOW" | "MODERATE" | "HIGH" | "CRITICAL" | string;
  executiveAssessment: string;
  recommendedActions: Array<{
    step: string;
    rationale: string;
    owner: string;
    priority: string;
  }>;
  scientificMechanismOrRule: string;
  humanApprovalRequired: boolean;
  approvalRole: string;
  assumptionsAndLimitations: string[];
  evidenceReferences: string[];
  suggestedNextAgent: string;
}

export interface PubChemResponse {
  source: string;
  provenance: string;
  retrievedAt: string;
  endpoint: string;
  recordUrl: string;
  compound: {
    cid: number;
    queryName: string;
    molecularFormula: string;
    molecularWeight: number | null;
    exactMass: number | null;
    canonicalSmiles: string;
    iupacName: string;
    xLogP: number | null;
    hBondDonorCount: number | null;
    hBondAcceptorCount: number | null;
    tpsa: number | null;
  };
}

export interface OpenFdaRecall {
  recallNumber: string;
  productDescription: string;
  reasonForRecall: string;
  classification: string;
  status: string;
  recallingFirm: string;
  reportDate: string;
  codeInfo: string;
  voluntaryMandated: string;
  distributionPattern: string;
}

export interface PubMedArticle {
  pmid: string;
  title: string;
  journal: string;
  pubDate: string;
  authors: string;
  url: string;
}

export type AppRoute =
  | "twin"
  | "inventory"
  | "returns"
  | "stability"
  | "workflow";
