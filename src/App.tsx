import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";
import { ArrowRight, X, Menu } from "lucide-react";
import {
  INITIAL_AUDIT_LOG,
  INITIAL_BATCHES,
  INITIAL_DISPOSALS,
  INITIAL_RETURNS,
} from "./data/seedData";
import {
  evaluateBatchRisk,
  formatCurrency,
  getWasteClassMeta,
  getZoneLabel,
} from "./lib/pharmaMath";
import type {
  AppRoute,
  AuditLogEntry,
  DisposalManifest,
  DisposalStage,
  MedicineBatch,
  ReturnOrder,
  ReturnStage,
  StorageZone,
  UserRole,
} from "./types/pharma";
import { PharmacyDepot3D } from "./components/PharmacyDepot3D";
import { InventoryView } from "./components/InventoryView";
import { ReturnsDisposalView } from "./components/ReturnsDisposalView";
import { StabilityLabView } from "./components/StabilityLabView";
import { WorkflowAiView } from "./components/WorkflowAiView";

const STORAGE_KEY = "medreturn_ai_workspace_v1";

interface PersistedState {
  batches: MedicineBatch[];
  returns: ReturnOrder[];
  disposals: DisposalManifest[];
  auditLog: AuditLogEntry[];
}

function loadInitialState(): PersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (Array.isArray(parsed.batches) && parsed.batches.length > 0) {
        return {
          batches: parsed.batches,
          returns: Array.isArray(parsed.returns) ? parsed.returns : INITIAL_RETURNS,
          disposals: Array.isArray(parsed.disposals) ? parsed.disposals : INITIAL_DISPOSALS,
          auditLog: Array.isArray(parsed.auditLog) ? parsed.auditLog : INITIAL_AUDIT_LOG,
        };
      }
    }
  } catch {
    // Fallback cleanly to illustrative seed dataset
  }
  return {
    batches: INITIAL_BATCHES,
    returns: INITIAL_RETURNS,
    disposals: INITIAL_DISPOSALS,
    auditLog: INITIAL_AUDIT_LOG,
  };
}

const NAV_ITEMS: Array<{ id: AppRoute; label: string }> = [
  { id: "twin", label: "3D Twin" },
  { id: "inventory", label: "Inventory" },
  { id: "returns", label: "Returns & Disposal" },
  { id: "stability", label: "Stability Lab" },
  { id: "workflow", label: "Workflow & AI" },
];

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);
  const [route, setRoute] = useState<AppRoute>("twin");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [batches, setBatches] = useState<MedicineBatch[]>(initial.batches);
  const [returns, setReturns] = useState<ReturnOrder[]>(initial.returns);
  const [disposals, setDisposals] = useState<DisposalManifest[]>(initial.disposals);
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>(initial.auditLog);

  const [activeRole, setActiveRole] = useState<UserRole>("Chief Pharmacist");
  const [simulatedOffsetDays, setSimulatedOffsetDays] = useState(0);
  const [selectedBatchId, setSelectedBatchId] = useState<string | null>(null);
  const [focusZoneRequest, setFocusZoneRequest] = useState<StorageZone | "overview" | null>(null);

  // Quick Return Modal triggered from top-bar primary CTA
  const [showReturnModal, setShowReturnModal] = useState(false);
  const [modalBatchId, setModalBatchId] = useState<string>(initial.batches[0]?.id ?? "");
  const [modalQty, setModalQty] = useState("50");
  const [modalReason, setModalReason] = useState<ReturnOrder["reason"]>("near_expiry");
  const [modalNotes, setModalNotes] = useState("");
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const payload: PersistedState = { batches, returns, disposals, auditLog };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues
    }
  }, [batches, returns, disposals, auditLog]);

  function notify(msg: string) {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((curr) => (curr === msg ? null : curr)), 3200);
  }

  function appendAudit(entry: Omit<AuditLogEntry, "id" | "timestamp">) {
    setAuditLog((prev) => [
      {
        ...entry,
        id: `AUD-${Math.floor(100 + Math.random() * 899)}`,
        timestamp: new Date().toISOString(),
      },
      ...prev,
    ]);
  }

  function handleAddBatch(newBatch: MedicineBatch) {
    setBatches((prev) => [newBatch, ...prev]);
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: "Batch Registered",
      entityType: "batch",
      entityId: newBatch.batchNumber,
      details: `Added ${newBatch.quantityUnits} units of ${newBatch.drugName} to ${getZoneLabel(newBatch.storageZone)}.`,
    });
    notify(`Registered ${newBatch.drugName} (${newBatch.batchNumber})`);
  }

  function handleMoveZone(batchId: string, zone: StorageZone) {
    const target = batches.find((b) => b.id === batchId);
    if (!target) return;
    setBatches((prev) =>
      prev.map((b) =>
        b.id === batchId
          ? {
              ...b,
              storageZone: zone,
              status: zone === "quarantine" ? "quarantined" : zone === "disposal" ? "expired" : b.status,
            }
          : b
      )
    );
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: "Zone Transfer",
      entityType: "batch",
      entityId: target.batchNumber,
      details: `Moved ${target.drugName} to ${getZoneLabel(zone)}.`,
    });
    notify(`Moved ${target.batchNumber} to ${getZoneLabel(zone)}`);
  }

  function handleCreateReturn(
    batch: MedicineBatch,
    qty: number,
    reason: ReturnOrder["reason"],
    notes: string
  ) {
    const safeQty = Math.max(1, Math.min(batch.quantityUnits, qty));
    const estCredit = Number((safeQty * batch.unitCostUsd * (batch.creditRecoveryPct / 100)).toFixed(2));
    const newOrder: ReturnOrder = {
      id: `RET-${Date.now()}`,
      rmaNumber: `RMA-${batch.manufacturer.slice(0, 3).toUpperCase().replace(/[^A-Z]/g, "X")}-${Math.floor(1000 + Math.random() * 8999)}`,
      batchId: batch.id,
      drugName: batch.drugName,
      batchNumber: batch.batchNumber,
      manufacturer: batch.manufacturer,
      quantityUnits: safeQty,
      estimatedCreditUsd: estCredit,
      reason,
      stage: "requested",
      carrier: batch.storageZone === "cold_chain" ? "CryoReverse Express" : "MedTransit Reverse",
      trackingCode: "Pending Dispatch",
      createdAt: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
      notes,
    };

    setReturns((prev) => [newOrder, ...prev]);
    setBatches((prev) =>
      prev.map((b) =>
        b.id === batch.id
          ? { ...b, storageZone: "quarantine", status: "quarantined" }
          : b
      )
    );
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: "RMA Return Created",
      entityType: "return",
      entityId: newOrder.rmaNumber,
      details: `Requested return of ${safeQty} units ${batch.drugName} (est. credit ${formatCurrency(estCredit)}).`,
    });
    notify(`Created ${newOrder.rmaNumber} and moved batch to Quarantine`);
  }

  function handleCreateDisposal(batch: MedicineBatch, qty = batch.quantityUnits) {
    const meta = getWasteClassMeta(batch.wasteClass);
    const weightKg = Number((qty * 0.04).toFixed(2));
    const manifest: DisposalManifest = {
      id: `DSP-${Date.now()}`,
      manifestNumber: `BMWM-${batch.wasteClass.slice(0, 3).toUpperCase()}-${Math.floor(1000 + Math.random() * 8999)}`,
      batchId: batch.id,
      drugName: batch.drugName,
      batchNumber: batch.batchNumber,
      wasteClass: batch.wasteClass,
      quantityUnits: qty,
      weightKg,
      facilityName: "Apex EcoMed TSDF Rotary Kiln",
      destructionMethod: meta.method,
      kilnTempC: meta.kilnTempC,
      estimatedCostUsd: Number((qty * 0.85).toFixed(2)),
      stage: "segregated",
      witnessName: activeRole,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setDisposals((prev) => [manifest, ...prev]);
    setBatches((prev) =>
      prev.map((b) =>
        b.id === batch.id ? { ...b, storageZone: "disposal", status: "expired" } : b
      )
    );
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: "Disposal Manifest Created",
      entityType: "disposal",
      entityId: manifest.manifestNumber,
      details: `Segregated ${qty} units ${batch.drugName} (${meta.label}) for ${meta.kilnTempC} °C destruction.`,
    });
    notify(`Logged Disposal Manifest ${manifest.manifestNumber}`);
  }

  function handleAdvanceReturn(orderId: string, nextStage: ReturnStage) {
    const target = returns.find((r) => r.id === orderId);
    if (!target) return;
    setReturns((prev) =>
      prev.map((r) =>
        r.id === orderId
          ? {
              ...r,
              stage: nextStage,
              updatedAt: new Date().toISOString().slice(0, 10),
              approvedBy: nextStage === "qa_approved" || nextStage === "pharmacist_verified" ? activeRole : r.approvedBy,
              trackingCode:
                nextStage === "in_transit" && r.trackingCode === "Pending Dispatch"
                  ? `MRX-${Math.floor(10000 + Math.random() * 89999)}`
                  : r.trackingCode,
            }
          : r
      )
    );
    if (nextStage === "credit_settled") {
      setBatches((prev) =>
        prev.map((b) => (b.id === target.batchId ? { ...b, status: "returned" } : b))
      );
    }
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: `RMA Stage → ${nextStage.replace(/_/g, " ")}`,
      entityType: "return",
      entityId: target.rmaNumber,
      details: `${target.drugName} (${target.quantityUnits} units) updated by ${activeRole}.`,
    });
    notify(`${target.rmaNumber} updated to ${nextStage.replace(/_/g, " ")}`);
  }

  function handleAdvanceDisposal(manifestId: string, nextStage: DisposalStage) {
    const target = disposals.find((d) => d.id === manifestId);
    if (!target) return;
    setDisposals((prev) =>
      prev.map((d) =>
        d.id === manifestId
          ? {
              ...d,
              stage: nextStage,
              certifiedAt:
                nextStage === "destroyed_certified"
                  ? new Date().toISOString().slice(0, 10)
                  : d.certifiedAt,
            }
          : d
      )
    );
    if (nextStage === "destroyed_certified") {
      setBatches((prev) =>
        prev.map((b) => (b.id === target.batchId ? { ...b, status: "disposed" } : b))
      );
    }
    appendAudit({
      actor: activeRole,
      role: activeRole,
      action: `Disposal → ${nextStage.replace(/_/g, " ")}`,
      entityType: "disposal",
      entityId: target.manifestNumber,
      details: `${target.drugName} destruction workflow updated.`,
    });
    notify(`${target.manifestNumber} updated to ${nextStage.replace(/_/g, " ")}`);
  }

  function handleInspectIn3D(batchId: string, zone: StorageZone) {
    setSelectedBatchId(batchId);
    setFocusZoneRequest(zone);
    setRoute("twin");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Live overview KPIs computed dynamically with simulatedOffsetDays
  const overviewStats = useMemo(() => {
    let totalInventoryValue = 0;
    let atRiskValue = 0;
    let expiredValue = 0;
    let recoverableCredit = 0;
    const buckets = [
      { label: "Expired", value: 0, count: 0, color: "#be123c" },
      { label: "≤ 30d", value: 0, count: 0, color: "#ea580c" },
      { label: "31–90d", value: 0, count: 0, color: "#d97706" },
      { label: "91–180d", value: 0, count: 0, color: "#0284c7" },
      { label: "> 180d", value: 0, count: 0, color: "#0f766e" },
    ];
    const alerts: Array<{ batch: MedicineBatch; risk: ReturnType<typeof evaluateBatchRisk> }> = [];

    for (const batch of batches) {
      if (batch.status === "disposed" || batch.status === "returned") continue;
      const risk = evaluateBatchRisk(batch, simulatedOffsetDays);
      totalInventoryValue += risk.totalValueUsd;
      if (risk.daysToExpiry <= 0) {
        expiredValue += risk.totalValueUsd;
        buckets[0].value += Math.round(risk.totalValueUsd);
        buckets[0].count += 1;
      } else if (risk.daysToExpiry <= 30) {
        atRiskValue += risk.valueAtRiskUsd;
        recoverableCredit += risk.expectedCreditUsd;
        buckets[1].value += Math.round(risk.totalValueUsd);
        buckets[1].count += 1;
      } else if (risk.daysToExpiry <= 90) {
        atRiskValue += risk.valueAtRiskUsd;
        recoverableCredit += risk.expectedCreditUsd;
        buckets[2].value += Math.round(risk.totalValueUsd);
        buckets[2].count += 1;
      } else if (risk.daysToExpiry <= 180) {
        buckets[3].value += Math.round(risk.totalValueUsd);
        buckets[3].count += 1;
      } else {
        buckets[4].value += Math.round(risk.totalValueUsd);
        buckets[4].count += 1;
      }

      if (risk.riskTier === "EXPIRED" || risk.riskTier === "CRITICAL" || risk.riskTier === "HIGH") {
        alerts.push({ batch, risk });
      }
    }

    alerts.sort((a, b) => b.risk.riskScore - a.risk.riskScore);
    const settledOrPendingRma = returns
      .filter((r) => r.stage !== "rejected")
      .reduce((s, r) => s + r.estimatedCreditUsd, 0);

    return {
      totalInventoryValue,
      atRiskValue,
      expiredValue,
      recoverableCredit,
      settledOrPendingRma,
      buckets,
      alerts: alerts.slice(0, 6),
    };
  }, [batches, returns, simulatedOffsetDays]);

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8FA] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            onClick={() => setRoute("twin")}
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            MedReturn AI
          </button>

          {/* Zone 2: 5 concise single-line text nav links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => setRoute(item.id)}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b-2 ${
                  route === item.id
                    ? "text-slate-900 border-[#0f766e]"
                    : "border-transparent hover:text-slate-900 hover:border-slate-300"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                setModalBatchId(batches[0]?.id ?? "");
                setShowReturnModal(true);
              }}
              className="px-4 py-2 text-xs font-medium bg-[#0f766e] text-white rounded-md hover:bg-[#115e59] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Log Return
            </button>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Toggle navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Mobile navigation drawer */}
        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-5 py-3 flex flex-col gap-1">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                onClick={() => {
                  setRoute(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`text-left py-2 text-sm font-medium cursor-pointer ${
                  route === item.id ? "text-[#0f766e]" : "text-slate-600"
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-5 sm:px-8 py-6 sm:py-8">
        {route === "twin" && (
          <div className="space-y-6">
            {/* Compact Workspace Title & Role Selector (below header per Top Bar Contract) */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
                  Pharmaceutical Returns &amp; Expiry Digital Twin
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Interactive 3D GMP depot · Arrhenius thermal risk forecasting · Closed-loop reverse logistics &amp; authorized disposal
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap shrink-0">
                <span>Role:</span>
                <select
                  value={activeRole}
                  onChange={(e) => setActiveRole(e.target.value as UserRole)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md bg-white text-slate-900 cursor-pointer"
                >
                  <option value="Chief Pharmacist">Chief Pharmacist</option>
                  <option value="QA Manager">QA Manager</option>
                  <option value="Logistics Coordinator">Logistics Coordinator</option>
                  <option value="Regulatory Officer">Regulatory Officer</option>
                  <option value="B.Pharm Student">B.Pharm Student</option>
                </select>
              </label>
            </div>

            {/* Hero 3D Interactive Depot */}
            <PharmacyDepot3D
              batches={batches}
              selectedBatchId={selectedBatchId}
              onSelectBatch={setSelectedBatchId}
              simulatedOffsetDays={simulatedOffsetDays}
              onChangeOffsetDays={setSimulatedOffsetDays}
              focusZoneRequest={focusZoneRequest}
              onFocusHandled={() => setFocusZoneRequest(null)}
            />

            {/* 4-Column Quantitative KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
                  Active Stock Valuation
                </p>
                <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1.5">
                  {formatCurrency(overviewStats.totalInventoryValue)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {batches.filter((b) => b.status !== "disposed" && b.status !== "returned").length} active / quarantined lots
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
                  Surplus At Risk (≤ 90d)
                </p>
                <p className="text-2xl font-mono font-semibold text-[#b45309] tabular-nums mt-1.5">
                  {formatCurrency(overviewStats.atRiskValue)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Est. returnable credit: {formatCurrency(overviewStats.recoverableCredit)}
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
                  Expired Pending Disposal
                </p>
                <p className="text-2xl font-mono font-semibold text-[#be123c] tabular-nums mt-1.5">
                  {formatCurrency(overviewStats.expiredValue)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  At horizon +{simulatedOffsetDays} days
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
                  RMA Credit Pipeline
                </p>
                <p className="text-2xl font-mono font-semibold text-[#0f766e] tabular-nums mt-1.5">
                  {formatCurrency(overviewStats.settledOrPendingRma)}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {returns.length} return orders · {disposals.length} disposal manifests
                </p>
              </div>
            </div>

            {/* Secondary Split: Expiry Horizon Chart + Automatic Expiry Alerts */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Expiry Horizon Distribution (USD)</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Simulated at +{simulatedOffsetDays} days forward · Illustrative pharmacy stock
                    </p>
                  </div>
                  <button
                    onClick={() => setRoute("stability")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0f766e] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Stability Lab <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="h-[240px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={overviewStats.buckets} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748b" }} tickFormatter={(v) => `$${Math.round(v / 1000)}k`} />
                      <Tooltip
                        contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #cbd5e1" }}
                        formatter={(value: unknown, _name, props: { payload?: { count?: number } }) => [
                          `${formatCurrency(Number(value))} (${props.payload?.count ?? 0} batches)`,
                          "Stock Value",
                        ]}
                      />
                      <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                        {overviewStats.buckets.map((entry) => (
                          <Cell key={entry.label} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg p-5">
                <div className="flex items-center justify-between mb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Automatic Expiry &amp; Thermal Alerts</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Ranked by deterministic Arrhenius risk score (0–100)
                    </p>
                  </div>
                  <button
                    onClick={() => setRoute("inventory")}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0f766e] hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Full Inventory <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                {overviewStats.alerts.length === 0 ? (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No high-risk or expired batches at this forecast offset.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {overviewStats.alerts.map(({ batch, risk }) => (
                      <div key={batch.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-900 truncate">{batch.drugName}</p>
                          <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                            {batch.batchNumber} ·{" "}
                            <span className={risk.daysToExpiry <= 0 ? "text-[#be123c] font-semibold" : "text-[#b45309] font-semibold"}>
                              {risk.daysToExpiry <= 0 ? `EXPIRED ${Math.abs(risk.daysToExpiry)}d` : `${risk.daysToExpiry}d left`}
                            </span>
                            {risk.excursionDaysLost > 0 ? ` · Δ -${risk.excursionDaysLost}d thermal` : ""}
                            {" · "}Risk {risk.riskScore}/100
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            onClick={() => handleInspectIn3D(batch.id, batch.storageZone)}
                            className="px-2 py-1 text-[11px] font-medium border border-slate-200 rounded text-slate-700 hover:border-slate-400 cursor-pointer"
                          >
                            Focus 3D
                          </button>
                          {risk.daysToExpiry <= 0 ? (
                            <button
                              onClick={() => {
                                handleCreateDisposal(batch);
                                setRoute("returns");
                              }}
                              className="px-2 py-1 text-[11px] font-medium border border-rose-200 bg-rose-50 rounded text-[#be123c] hover:bg-rose-100 cursor-pointer"
                            >
                              Dispose
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                handleCreateReturn(
                                  batch,
                                  Math.max(1, risk.surplusUnitsAtRisk || Math.ceil(batch.quantityUnits * 0.25)),
                                  "near_expiry",
                                  "Auto-triggered from Expiry & Thermal Alert queue."
                                );
                                setRoute("returns");
                              }}
                              className="px-2 py-1 text-[11px] font-medium border border-teal-200 bg-teal-50 rounded text-[#0f766e] hover:bg-teal-100 cursor-pointer"
                            >
                              Return
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {route === "inventory" && (
          <InventoryView
            batches={batches}
            simulatedOffsetDays={simulatedOffsetDays}
            onAddBatch={handleAddBatch}
            onMoveZone={handleMoveZone}
            onInitiateReturn={(batch) => {
              const risk = evaluateBatchRisk(batch, simulatedOffsetDays);
              handleCreateReturn(
                batch,
                Math.max(1, risk.surplusUnitsAtRisk || Math.ceil(batch.quantityUnits * 0.25)),
                risk.excursionDaysLost > 2 ? "temperature_excursion" : "near_expiry",
                "Initiated from Inventory Intelligence table."
              );
              setRoute("returns");
            }}
            onSendToDisposal={(batch) => {
              handleCreateDisposal(batch);
              setRoute("returns");
            }}
            onInspectIn3D={handleInspectIn3D}
          />
        )}

        {route === "returns" && (
          <ReturnsDisposalView
            batches={batches}
            returns={returns}
            disposals={disposals}
            activeRole={activeRole}
            onAdvanceReturn={handleAdvanceReturn}
            onAdvanceDisposal={handleAdvanceDisposal}
            onCreateReturn={handleCreateReturn}
            onCreateDisposal={handleCreateDisposal}
          />
        )}

        {route === "stability" && <StabilityLabView />}

        {route === "workflow" && (
          <WorkflowAiView
            batches={batches}
            auditLog={auditLog}
            activeRole={activeRole}
            simulatedOffsetDays={simulatedOffsetDays}
            onLogAudit={appendAudit}
          />
        )}
      </main>

      {/* Clean Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 py-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
          <span>MedReturn AI · B.Pharm Pharmaceutical Returns, Stability &amp; Reverse-Logistics Workstation</span>
          <span>Live APIs: PubChem · OpenFDA · PubMed · Demo stock is illustrative only</span>
        </div>
      </footer>

      {/* Quick Return Modal (Top-Bar CTA) */}
      {showReturnModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-lg w-full max-w-md p-5 space-y-4 shadow-lg">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">Log Pharmaceutical Return (RMA)</h2>
              <button
                onClick={() => setShowReturnModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const batch = batches.find((b) => b.id === modalBatchId);
                if (!batch) return;
                handleCreateReturn(
                  batch,
                  Number(modalQty) || 1,
                  modalReason,
                  modalNotes.trim() || "Logged via quick return action."
                );
                setModalNotes("");
                setShowReturnModal(false);
                setRoute("returns");
              }}
              className="space-y-3 text-xs"
            >
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Medicine Batch</span>
                <select
                  value={modalBatchId}
                  onChange={(e) => setModalBatchId(e.target.value)}
                  className="w-full px-2.5 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.drugName} ({b.batchNumber}) · {b.quantityUnits} u
                    </option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Quantity Units</span>
                  <input
                    type="number"
                    min="1"
                    value={modalQty}
                    onChange={(e) => setModalQty(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Reason</span>
                  <select
                    value={modalReason}
                    onChange={(e) => setModalReason(e.target.value as ReturnOrder["reason"])}
                    className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="near_expiry">Near-Expiry</option>
                    <option value="expired">Expired</option>
                    <option value="recall">Recall</option>
                    <option value="temperature_excursion">Thermal Excursion</option>
                    <option value="packaging_damage">Damaged</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium text-slate-700">Justification / Notes</span>
                <textarea
                  rows={2}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  placeholder="Optional QA notes or recall notice reference..."
                  className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded"
                />
              </label>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowReturnModal(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium bg-[#0f766e] text-white rounded hover:bg-[#115e59] cursor-pointer"
                >
                  Submit Return
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quiet Toast Feedback */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-2.5 rounded-md shadow-md">
          {toastMsg}
        </div>
      )}
    </div>
  );
}
