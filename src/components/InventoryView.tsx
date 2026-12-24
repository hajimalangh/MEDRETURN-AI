import { useMemo, useState } from "react";
import {
  Search,
  Plus,
  ExternalLink,
  RotateCcw,
  AlertTriangle,
  Database,
  ArrowUpRight,
  X,
} from "lucide-react";
import type {
  MedicineBatch,
  OpenFdaRecall,
  PubChemResponse,
  StorageZone,
  WasteClass,
} from "../types/pharma";
import {
  evaluateBatchRisk,
  formatCurrency,
  getZoneLabel,
} from "../lib/pharmaMath";

interface InventoryViewProps {
  batches: MedicineBatch[];
  simulatedOffsetDays: number;
  onAddBatch: (batch: MedicineBatch) => void;
  onMoveZone: (batchId: string, zone: StorageZone) => void;
  onInitiateReturn: (batch: MedicineBatch) => void;
  onSendToDisposal: (batch: MedicineBatch) => void;
  onInspectIn3D: (batchId: string, zone: StorageZone) => void;
}

const RISK_TEXT: Record<string, string> = {
  SAFE: "text-[#0f766e]",
  WATCH: "text-[#0284c7]",
  HIGH: "text-[#b45309]",
  CRITICAL: "text-[#c2410c]",
  EXPIRED: "text-[#be123c]",
};

const RISK_GLYPH: Record<string, string> = {
  SAFE: "●",
  WATCH: "○",
  HIGH: "▲",
  CRITICAL: "▲",
  EXPIRED: "■",
};

export function InventoryView({
  batches,
  simulatedOffsetDays,
  onAddBatch,
  onMoveZone,
  onInitiateReturn,
  onSendToDisposal,
  onInspectIn3D,
}: InventoryViewProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [riskFilter, setRiskFilter] = useState<string>("all");
  const [showAddForm, setShowAddForm] = useState(false);

  // Live PubChem & OpenFDA scientific lookup state
  const [lookupTerm, setLookupTerm] = useState("Amoxicillin");
  const [pubchemData, setPubchemData] = useState<PubChemResponse | null>(null);
  const [pubchemLoading, setPubchemLoading] = useState(false);
  const [pubchemError, setPubchemError] = useState<string | null>(null);

  const [fdaRecalls, setFdaRecalls] = useState<OpenFdaRecall[] | null>(null);
  const [fdaTotal, setFdaTotal] = useState<number>(0);
  const [fdaLoading, setFdaLoading] = useState(false);
  const [fdaError, setFdaError] = useState<string | null>(null);
  const [fdaRetrievedAt, setFdaRetrievedAt] = useState<string | null>(null);

  // Add batch form fields
  const [formDrug, setFormDrug] = useState("");
  const [formApi, setFormApi] = useState("");
  const [formBatchNo, setFormBatchNo] = useState("");
  const [formMfr, setFormMfr] = useState("");
  const [formZone, setFormZone] = useState<StorageZone>("ambient_a");
  const [formQty, setFormQty] = useState("100");
  const [formCost, setFormCost] = useState("4.50");
  const [formDemand, setFormDemand] = useState("40");
  const [formExpiry, setFormExpiry] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 55);
    return d.toISOString().slice(0, 10);
  });
  const [formMaxTemp, setFormMaxTemp] = useState("24");
  const [formExcHours, setFormExcHours] = useState("0");
  const [formWaste, setFormWaste] = useState<WasteClass>("non_hazardous_solid");
  const [formError, setFormError] = useState<string | null>(null);

  const enriched = useMemo(() => {
    return batches
      .map((batch) => ({ batch, risk: evaluateBatchRisk(batch, simulatedOffsetDays) }))
      .filter(({ batch, risk }) => {
        if (zoneFilter !== "all" && batch.storageZone !== zoneFilter) return false;
        if (riskFilter !== "all" && risk.riskTier !== riskFilter) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase();
          return (
            batch.drugName.toLowerCase().includes(q) ||
            batch.batchNumber.toLowerCase().includes(q) ||
            batch.apiName.toLowerCase().includes(q) ||
            batch.ndc.toLowerCase().includes(q) ||
            batch.manufacturer.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.risk.riskScore - a.risk.riskScore);
  }, [batches, simulatedOffsetDays, zoneFilter, riskFilter, searchQuery]);

  async function runScientificLookup(termToFetch?: string) {
    const term = (termToFetch ?? lookupTerm).trim();
    if (!term) return;
    setLookupTerm(term);

    setPubchemLoading(true);
    setPubchemError(null);
    setFdaLoading(true);
    setFdaError(null);

    const [pcResult, fdaResult] = await Promise.allSettled([
      fetch(`/api/pubchem/compound?name=${encodeURIComponent(term)}`).then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
        return json as PubChemResponse;
      }),
      fetch(`/api/openfda/recalls?search=${encodeURIComponent(term)}`).then(async (r) => {
        const json = await r.json();
        if (!r.ok) throw new Error(json.error || `HTTP ${r.status}`);
        return json as {
          results: OpenFdaRecall[];
          totalMatches: number;
          retrievedAt: string;
        };
      }),
    ]);

    if (pcResult.status === "fulfilled") {
      setPubchemData(pcResult.value);
    } else {
      setPubchemData(null);
      setPubchemError(pcResult.reason instanceof Error ? pcResult.reason.message : "Lookup failed");
    }
    setPubchemLoading(false);

    if (fdaResult.status === "fulfilled") {
      setFdaRecalls(fdaResult.value.results);
      setFdaTotal(fdaResult.value.totalMatches);
      setFdaRetrievedAt(fdaResult.value.retrievedAt);
    } else {
      setFdaRecalls(null);
      setFdaError(fdaResult.reason instanceof Error ? fdaResult.reason.message : "Recall fetch failed");
    }
    setFdaLoading(false);
  }

  function handleCreateBatch(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const qty = Number(formQty);
    const cost = Number(formCost);
    const demand = Number(formDemand);
    const maxTemp = Number(formMaxTemp);
    const excHrs = Number(formExcHours);

    if (!formDrug.trim() || !formBatchNo.trim()) {
      setFormError("Drug name and batch number are required.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(cost) || cost < 0) {
      setFormError("Quantity must be greater than 0 and unit cost non-negative.");
      return;
    }

    const recTemp = formZone === "cold_chain" ? 5 : 22;
    const newBatch: MedicineBatch = {
      id: `BAT-${Math.floor(2000 + Math.random() * 7999)}`,
      drugName: formDrug.trim(),
      apiName: formApi.trim() || formDrug.trim().split(" ")[0],
      ndc: "0000-0000-00",
      batchNumber: formBatchNo.trim().toUpperCase(),
      manufacturer: formMfr.trim() || "Unspecified Supplier",
      category: formZone === "cold_chain" ? "Biologic / Cold-Chain" : "Analgesic",
      dosageForm: "Standard Unit",
      strength: "Labeled Strength",
      storageZone: formZone,
      recommendedTempC: recTemp,
      maxObservedTempC: Number.isFinite(maxTemp) ? maxTemp : recTemp,
      excursionHours: Number.isFinite(excHrs) && excHrs >= 0 ? excHrs : 0,
      activationEnergyKjMol: formZone === "cold_chain" ? 92 : 80,
      quantityUnits: Math.round(qty),
      unitCostUsd: cost,
      monthlyDemandUnits: Math.max(1, Math.round(demand || 10)),
      expiryDate: formExpiry,
      manufacturedDate: new Date().toISOString().slice(0, 10),
      creditWindowDaysBeforeExpiry: 60,
      creditRecoveryPct: formWaste === "non_hazardous_solid" ? 75 : 50,
      wasteClass: formWaste,
      status: "active",
      rackSlot: { bay: 0, shelf: 0, slot: 0 },
    };

    onAddBatch(newBatch);
    setFormDrug("");
    setFormApi("");
    setFormBatchNo("");
    setFormMfr("");
    setShowAddForm(false);
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Inventory &amp; Expiry Intelligence
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            First-order Arrhenius excursion adjusted risk index across illustrative pharmacy stock · Forecast offset:{" "}
            <span className="font-mono font-semibold text-slate-900 tabular-nums">+{simulatedOffsetDays}d</span>
          </p>
        </div>

        <button
          onClick={() => setShowAddForm((v) => !v)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-[#0f766e] text-white rounded-md hover:bg-[#115e59] transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          {showAddForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          {showAddForm ? "Close Form" : "Register Batch"}
        </button>
      </div>

      {/* Add Batch Inline Panel */}
      {showAddForm && (
        <form
          onSubmit={handleCreateBatch}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Register New Pharmaceutical Batch</h2>
            <span className="text-xs text-slate-500">Saved locally to browser ledger</span>
          </div>

          {formError && (
            <p className="text-xs text-[#be123c] bg-rose-50 border border-rose-200 rounded px-3 py-2">
              {formError}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Drug Name *</span>
              <input
                value={formDrug}
                onChange={(e) => setFormDrug(e.target.value)}
                placeholder="e.g., Amoxicillin Capsule"
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Generic API (PubChem)</span>
              <input
                value={formApi}
                onChange={(e) => setFormApi(e.target.value)}
                placeholder="e.g., Amoxicillin"
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Batch Number *</span>
              <input
                value={formBatchNo}
                onChange={(e) => setFormBatchNo(e.target.value)}
                placeholder="e.g., AMX-26-991"
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Manufacturer</span>
              <input
                value={formMfr}
                onChange={(e) => setFormMfr(e.target.value)}
                placeholder="e.g., Cipla Ltd"
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Storage Zone</span>
              <select
                value={formZone}
                onChange={(e) => setFormZone(e.target.value as StorageZone)}
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0f766e]"
              >
                <option value="ambient_a">Ambient Rack A (15–25 °C)</option>
                <option value="ambient_b">Ambient Rack B (15–25 °C)</option>
                <option value="cold_chain">Cold-Chain Vault (2–8 °C)</option>
                <option value="quarantine">Quarantine Bay</option>
                <option value="disposal">Authorized Disposal</option>
              </select>
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Expiry Date</span>
              <input
                type="date"
                value={formExpiry}
                onChange={(e) => setFormExpiry(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Quantity (units)</span>
              <input
                type="number"
                min="1"
                value={formQty}
                onChange={(e) => setFormQty(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Unit Cost (USD)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={formCost}
                onChange={(e) => setFormCost(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Monthly Demand (units)</span>
              <input
                type="number"
                min="1"
                value={formDemand}
                onChange={(e) => setFormDemand(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Max Observed Temp (°C)</span>
              <input
                type="number"
                step="0.1"
                value={formMaxTemp}
                onChange={(e) => setFormMaxTemp(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Excursion Duration (hrs)</span>
              <input
                type="number"
                min="0"
                value={formExcHours}
                onChange={(e) => setFormExcHours(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>
            <label className="text-xs text-slate-600 space-y-1">
              <span className="font-medium">Waste Classification</span>
              <select
                value={formWaste}
                onChange={(e) => setFormWaste(e.target.value as WasteClass)}
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0f766e]"
              >
                <option value="non_hazardous_solid">Non-Hazardous Solid</option>
                <option value="biologic_sharps">Biologic / Injectable</option>
                <option value="cytotoxic_hazardous">Cytotoxic / Hazardous</option>
                <option value="controlled_substance">Controlled Substance</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-1.5 text-xs font-medium bg-[#0f766e] text-white rounded hover:bg-[#115e59] cursor-pointer"
            >
              Save Batch
            </button>
          </div>
        </form>
      )}

      {/* Search & Segmented Filters */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-lg p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search drug, batch number, NDC, API, or manufacturer..."
            className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded focus:outline-none focus:border-[#0f766e]"
          />
        </div>

        <select
          value={zoneFilter}
          onChange={(e) => setZoneFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded bg-white text-slate-700 cursor-pointer"
        >
          <option value="all">All Zones</option>
          <option value="ambient_a">Ambient A</option>
          <option value="ambient_b">Ambient B</option>
          <option value="cold_chain">Cold-Chain</option>
          <option value="quarantine">Quarantine</option>
          <option value="disposal">Disposal</option>
        </select>

        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
          {["all", "EXPIRED", "CRITICAL", "HIGH", "SAFE"].map((tier) => (
            <button
              key={tier}
              onClick={() => setRiskFilter(tier)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                riskFilter === tier
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {tier === "all" ? "All" : tier.charAt(0) + tier.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
      </div>

      {/* Main Batch Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Drug &amp; Batch</th>
                <th className="py-3 px-3">Storage Zone</th>
                <th className="py-3 px-3 text-right">Qty</th>
                <th className="py-3 px-3 text-right">Expiry (Δ)</th>
                <th className="py-3 px-3 text-right">Thermal Loss</th>
                <th className="py-3 px-3">Risk Index</th>
                <th className="py-3 px-3 text-right">Value at Risk</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {enriched.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-sm text-slate-500">
                    No batches match your current search or filter criteria.
                  </td>
                </tr>
              ) : (
                enriched.map(({ batch, risk }) => (
                  <tr key={batch.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{batch.drugName}</p>
                      <p className="text-xs font-mono text-slate-500 mt-0.5">
                        {batch.batchNumber} · {batch.manufacturer} · NDC {batch.ndc}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-xs text-slate-600">
                      <select
                        value={batch.storageZone}
                        onChange={(e) => onMoveZone(batch.id, e.target.value as StorageZone)}
                        className="text-xs border border-slate-200 rounded px-1.5 py-1 bg-white text-slate-700 cursor-pointer"
                        aria-label={`Change zone for ${batch.drugName}`}
                      >
                        <option value="ambient_a">Ambient A</option>
                        <option value="ambient_b">Ambient B</option>
                        <option value="cold_chain">Cold-Chain</option>
                        <option value="quarantine">Quarantine</option>
                        <option value="disposal">Disposal</option>
                      </select>
                      <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                        {batch.recommendedTempC} °C ref / {batch.maxObservedTempC} °C max
                      </p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800">
                      {batch.quantityUnits.toLocaleString()}
                      <span className="block text-[11px] text-slate-400">
                        {risk.stockCoverDays}d cover
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          risk.daysToExpiry <= 0
                            ? "text-[#be123c] font-semibold"
                            : risk.daysToExpiry <= 45
                            ? "text-[#b45309] font-semibold"
                            : "text-slate-700"
                        }
                      >
                        {risk.daysToExpiry <= 0
                          ? `-${Math.abs(risk.daysToExpiry)}d`
                          : `${risk.daysToExpiry}d`}
                      </span>
                      <span className="block text-[11px] text-slate-400">{batch.expiryDate}</span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs">
                      {risk.excursionDaysLost > 0 ? (
                        <span className="text-[#c2410c]">
                          -{risk.excursionDaysLost}d
                          <span className="block text-[10px] text-slate-400">
                            {batch.excursionHours}h exc.
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">0.0d</span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-xs">
                      <span className={`font-semibold ${RISK_TEXT[risk.riskTier]}`}>
                        {RISK_GLYPH[risk.riskTier]} {risk.riskScore}/100 · {risk.riskTier}
                      </span>
                      <span className="block text-[11px] font-sans text-slate-500 mt-0.5">
                        {batch.status === "returned"
                          ? "In RMA Pipeline"
                          : batch.status === "disposed"
                          ? "On Disposal Manifest"
                          : getZoneLabel(batch.storageZone).split(" (")[0]}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span className="text-slate-900 font-medium">
                        {formatCurrency(risk.valueAtRiskUsd)}
                      </span>
                      {risk.expectedCreditUsd > 0 && (
                        <span className="block text-[11px] text-[#0f766e]">
                          est. +{formatCurrency(risk.expectedCreditUsd)} cr.
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          onClick={() => runScientificLookup(batch.apiName)}
                          title="Lookup API in PubChem & OpenFDA"
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded hover:border-[#0284c7] hover:text-[#0284c7] cursor-pointer whitespace-nowrap"
                        >
                          API Check
                        </button>
                        <button
                          onClick={() => onInspectIn3D(batch.id, batch.storageZone)}
                          className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-200 rounded hover:border-slate-400 cursor-pointer whitespace-nowrap"
                        >
                          3D
                        </button>
                        {risk.daysToExpiry <= 0 ? (
                          <button
                            onClick={() => onSendToDisposal(batch)}
                            className="px-2 py-1 text-[11px] font-medium text-[#be123c] border border-rose-200 bg-rose-50 rounded hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                          >
                            Dispose
                          </button>
                        ) : (
                          <button
                            onClick={() => onInitiateReturn(batch)}
                            className="px-2 py-1 text-[11px] font-medium text-[#0f766e] border border-teal-200 bg-teal-50 rounded hover:bg-teal-100 cursor-pointer whitespace-nowrap"
                          >
                            Return
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Real Scientific Databases Panel: PubChem PUG REST + OpenFDA Drug Enforcement */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Database className="w-4 h-4 text-[#0284c7]" />
              <h2 className="text-base font-semibold text-slate-900">
                Live Scientific &amp; Recall Verification (PubChem + OpenFDA)
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Real server-side API queries · No fabricated molecular properties or recall records
            </p>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runScientificLookup();
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={lookupTerm}
              onChange={(e) => setLookupTerm(e.target.value)}
              placeholder="API name (e.g. Aspirin, Insulin)"
              className="px-3 py-1.5 text-sm border border-slate-300 rounded w-56 focus:outline-none focus:border-[#0284c7]"
            />
            <button
              type="submit"
              disabled={pubchemLoading || fdaLoading}
              className="px-3.5 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
            >
              {pubchemLoading || fdaLoading ? "Querying..." : "Verify Drug"}
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* PubChem column */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                PubChem PUG REST · Molecular Descriptors
              </h3>
              <span className="text-[11px] font-mono text-[#0f766e]">REAL API</span>
            </div>

            {pubchemLoading && (
              <p className="text-sm text-slate-500 py-6">Fetching molecular properties from NCBI PubChem...</p>
            )}
            {pubchemError && !pubchemLoading && (
              <div className="border border-rose-200 bg-rose-50 text-[#be123c] rounded p-3 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{pubchemError}</span>
              </div>
            )}
            {!pubchemData && !pubchemLoading && !pubchemError && (
              <div className="border border-dashed border-slate-300 rounded p-5 text-xs text-slate-500">
                Click <strong>Verify Drug</strong> or any row&apos;s <strong>API Check</strong> button to retrieve live CID, formula, MW, XLogP, TPSA, and Canonical SMILES from PubChem.
              </div>
            )}
            {pubchemData && !pubchemLoading && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5 text-xs border border-slate-200 rounded p-3.5 bg-slate-50/50">
                  <div>
                    <span className="text-slate-500 block">CID</span>
                    <span className="font-mono font-semibold text-slate-900">{pubchemData.compound.cid}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Formula</span>
                    <span className="font-mono font-semibold text-slate-900">{pubchemData.compound.molecularFormula}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Molecular Weight</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {pubchemData.compound.molecularWeight ?? "N/A"} g/mol
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">XLogP</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {pubchemData.compound.xLogP ?? "N/A"}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">TPSA</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {pubchemData.compound.tpsa ?? "N/A"} Å²
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">H-Bond D / A</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {pubchemData.compound.hBondDonorCount ?? "—"} / {pubchemData.compound.hBondAcceptorCount ?? "—"}
                    </span>
                  </div>
                </div>
                <div className="text-xs space-y-1">
                  <p className="text-slate-500">
                    Canonical SMILES:{" "}
                    <span className="font-mono text-slate-800 break-all">
                      {pubchemData.compound.canonicalSmiles}
                    </span>
                  </p>
                  <p className="text-slate-500">
                    IUPAC:{" "}
                    <span className="text-slate-700">{pubchemData.compound.iupacName}</span>
                  </p>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-slate-400">
                    <span>Retrieved {new Date(pubchemData.retrievedAt).toLocaleTimeString()}</span>
                    <a
                      href={pubchemData.recordUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[#0284c7] hover:underline font-medium"
                    >
                      Open PubChem Record <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* OpenFDA column */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                OpenFDA Enforcement · Drug Recalls
              </h3>
              <span className="text-[11px] font-mono text-[#0f766e]">REAL API</span>
            </div>

            {fdaLoading && (
              <p className="text-sm text-slate-500 py-6">Checking OpenFDA enforcement recall database...</p>
            )}
            {fdaError && !fdaLoading && (
              <div className="border border-rose-200 bg-rose-50 text-[#be123c] rounded p-3 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fdaError}</span>
              </div>
            )}
            {!fdaRecalls && !fdaLoading && !fdaError && (
              <div className="border border-dashed border-slate-300 rounded p-5 text-xs text-slate-500">
                Query any generic API to inspect real US FDA Class I, II, and III enforcement recalls and withdrawal reasons relevant to pharmacy reverse logistics.
              </div>
            )}
            {fdaRecalls && !fdaLoading && (
              <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{fdaTotal.toLocaleString()} total matches (showing latest {fdaRecalls.length})</span>
                  {fdaRetrievedAt && <span>{new Date(fdaRetrievedAt).toLocaleTimeString()}</span>}
                </div>
                {fdaRecalls.length === 0 ? (
                  <p className="text-xs text-slate-600 py-3">
                    No matching OpenFDA enforcement recall entries returned for &ldquo;{lookupTerm}&rdquo;.
                  </p>
                ) : (
                  fdaRecalls.map((rec) => (
                    <div
                      key={rec.recallNumber}
                      className="border border-slate-200 rounded p-3 text-xs space-y-1 bg-slate-50/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-slate-900">
                          {rec.recallNumber} · {rec.classification}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {rec.reportDate ? rec.reportDate.replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3") : ""}
                        </span>
                      </div>
                      <p className="font-medium text-slate-800 line-clamp-2">{rec.productDescription}</p>
                      <p className="text-slate-600">
                        <span className="font-medium">Reason:</span> {rec.reasonForRecall}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {rec.recallingFirm} · {rec.status}
                      </p>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
        <span className="inline-flex items-center gap-1.5">
          <RotateCcw className="w-3.5 h-3.5" />
          Inventory &amp; risk computations use illustrative hospital stock paired with real Arrhenius equations.
        </span>
        <span className="inline-flex items-center gap-1 font-mono">
          {enriched.length} of {batches.length} batches shown <ArrowUpRight className="w-3 h-3" />
        </span>
      </div>
    </div>
  );
}
