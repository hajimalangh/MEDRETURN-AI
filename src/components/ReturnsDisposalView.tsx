import { useState } from "react";
import {
  Download,
  ArrowRight,
  CheckCircle2,
  Flame,
  Truck,
  FileText,
} from "lucide-react";
import type {
  DisposalManifest,
  DisposalStage,
  MedicineBatch,
  ReturnOrder,
  ReturnStage,
  UserRole,
} from "../types/pharma";
import { formatCurrency, getWasteClassMeta } from "../lib/pharmaMath";

interface ReturnsDisposalViewProps {
  batches: MedicineBatch[];
  returns: ReturnOrder[];
  disposals: DisposalManifest[];
  activeRole: UserRole;
  onAdvanceReturn: (orderId: string, nextStage: ReturnStage) => void;
  onAdvanceDisposal: (manifestId: string, nextStage: DisposalStage) => void;
  onCreateReturn: (batch: MedicineBatch, qty: number, reason: ReturnOrder["reason"], notes: string) => void;
  onCreateDisposal: (batch: MedicineBatch, qty: number) => void;
}

const RETURN_STAGE_ORDER: ReturnStage[] = [
  "requested",
  "pharmacist_verified",
  "qa_approved",
  "in_transit",
  "manufacturer_received",
  "credit_settled",
];

const RETURN_STAGE_LABEL: Record<ReturnStage, string> = {
  requested: "Requested",
  pharmacist_verified: "Pharmacist Verified",
  qa_approved: "QA Approved",
  in_transit: "In Transit",
  manufacturer_received: "Received at Depot",
  credit_settled: "Credit Settled",
  rejected: "Rejected",
};

const DISPOSAL_STAGE_ORDER: DisposalStage[] = [
  "segregated",
  "manifest_signed",
  "in_transit_tsdf",
  "destroyed_certified",
];

const DISPOSAL_STAGE_LABEL: Record<DisposalStage, string> = {
  segregated: "Segregated",
  manifest_signed: "Manifest Signed",
  in_transit_tsdf: "In Transit to TSDF",
  destroyed_certified: "Destroyed & Certified",
};

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReturnsDisposalView({
  batches,
  returns,
  disposals,
  activeRole,
  onAdvanceReturn,
  onAdvanceDisposal,
  onCreateReturn,
  onCreateDisposal,
}: ReturnsDisposalViewProps) {
  const [subTab, setSubTab] = useState<"returns" | "disposal">("returns");
  const [selectedBatchId, setSelectedBatchId] = useState<string>(batches[0]?.id ?? "");
  const [qtyInput, setQtyInput] = useState("40");
  const [reasonInput, setReasonInput] = useState<ReturnOrder["reason"]>("near_expiry");
  const [notesInput, setNotesInput] = useState("");

  const totalPendingCredit = returns
    .filter((r) => r.stage !== "rejected" && r.stage !== "credit_settled")
    .reduce((sum, r) => sum + r.estimatedCreditUsd, 0);
  const totalSettledCredit = returns
    .filter((r) => r.stage === "credit_settled")
    .reduce((sum, r) => sum + r.estimatedCreditUsd, 0);
  const totalDisposalMass = disposals.reduce((sum, d) => sum + d.weightKg, 0);

  const selectedBatch = batches.find((b) => b.id === selectedBatchId);

  function handleQuickReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedBatch) return;
    const qty = Math.max(1, Math.min(selectedBatch.quantityUnits, Number(qtyInput) || 1));
    onCreateReturn(selectedBatch, qty, reasonInput, notesInput.trim() || "Created via Returns console.");
    setNotesInput("");
  }

  function handleQuickDisposal() {
    if (!selectedBatch) return;
    const qty = Math.max(1, Math.min(selectedBatch.quantityUnits, Number(qtyInput) || 1));
    onCreateDisposal(selectedBatch, qty);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Returns, Reverse Logistics &amp; Safe Disposal
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Acting role: <span className="font-medium text-slate-900">{activeRole}</span> · Complete RMA chain-of-custody and authorized biomedical destruction manifests
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
            <button
              onClick={() => setSubTab("returns")}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subTab === "returns"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              RMA Returns ({returns.length})
            </button>
            <button
              onClick={() => setSubTab("disposal")}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subTab === "disposal"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Disposal Manifests ({disposals.length})
            </button>
          </div>
          <button
            onClick={() => {
              if (subTab === "returns") {
                downloadCsv(
                  "medreturn_rma_ledger.csv",
                  ["RMA", "Drug", "Batch", "Manufacturer", "Qty", "EstCreditUSD", "Reason", "Stage", "Tracking"],
                  returns.map((r) => [
                    r.rmaNumber,
                    r.drugName,
                    r.batchNumber,
                    r.manufacturer,
                    r.quantityUnits,
                    r.estimatedCreditUsd.toFixed(2),
                    r.reason,
                    r.stage,
                    r.trackingCode,
                  ])
                );
              } else {
                downloadCsv(
                  "medreturn_disposal_manifests.csv",
                  ["Manifest", "Drug", "Batch", "WasteClass", "Qty", "WeightKg", "Method", "KilnTempC", "Stage"],
                  disposals.map((d) => [
                    d.manifestNumber,
                    d.drugName,
                    d.batchNumber,
                    d.wasteClass,
                    d.quantityUnits,
                    d.weightKg,
                    d.destructionMethod,
                    d.kilnTempC,
                    d.stage,
                  ])
                );
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 bg-white text-slate-700 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Summary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Pending Credit Recovery</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {formatCurrency(totalPendingCredit)}
          </p>
          <p className="text-xs text-slate-500 mt-1">{returns.filter((r) => r.stage !== "credit_settled" && r.stage !== "rejected").length} active RMA orders</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Credits Settled</p>
          <p className="text-2xl font-mono font-semibold text-[#0f766e] tabular-nums mt-1">
            {formatCurrency(totalSettledCredit)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Closed-loop manufacturer recovery</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Hazardous / Expired Mass</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {totalDisposalMass.toFixed(2)} <span className="text-xs font-normal text-slate-400">kg</span>
          </p>
          <p className="text-xs text-slate-500 mt-1">{disposals.length} segregated waste manifests</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">Certified Destructions</p>
          <p className="text-2xl font-mono font-semibold text-slate-900 tabular-nums mt-1">
            {disposals.filter((d) => d.stage === "destroyed_certified").length} / {disposals.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">Rotary kiln ≥ 850–1100 °C</p>
        </div>
      </div>

      {/* Reverse Logistics Flow Diagram (SVG / Structured Chain) */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-slate-900">Reverse Logistics Corridor</h2>
          <span className="text-[11px] text-slate-500">Physical &amp; regulatory chain-of-custody</span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
          {[
            { icon: FileText, title: "1. Pharmacy Quarantine", desc: "Isolate near-expiry / recalled lots & verify batch NDC." },
            { icon: CheckCircle2, title: "2. QA & Credit Check", desc: "Approve RMA credit window or waste segregation class." },
            { icon: Truck, title: "3. Reverse Transit", desc: "Validated 2–8 °C or ambient sealed return freight." },
            { icon: Flame, title: "4. Recovery or Kiln", desc: "Manufacturer credit memo OR certified TSDF destruction." },
          ].map((node, i) => (
            <div key={node.title} className="relative flex items-start gap-3 p-3 rounded border border-slate-200 bg-slate-50/60">
              <node.icon className="w-4 h-4 text-[#0f766e] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-900">{node.title}</p>
                <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{node.desc}</p>
              </div>
              {i < 3 && (
                <ArrowRight className="hidden md:block w-3.5 h-3.5 text-slate-300 absolute -right-2.5 top-1/2 -translate-y-1/2 bg-white z-10" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Quick Action Intake Form */}
      <form
        onSubmit={handleQuickReturn}
        className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-end gap-3"
      >
        <label className="text-xs text-slate-600 space-y-1 flex-1 min-w-[200px]">
          <span className="font-medium">Select Batch</span>
          <select
            value={selectedBatchId}
            onChange={(e) => setSelectedBatchId(e.target.value)}
            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
          >
            {batches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.drugName} ({b.batchNumber}) — {b.quantityUnits} units
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-slate-600 space-y-1 w-28">
          <span className="font-medium">Quantity</span>
          <input
            type="number"
            min="1"
            max={selectedBatch?.quantityUnits ?? 10000}
            value={qtyInput}
            onChange={(e) => setQtyInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded"
          />
        </label>
        <label className="text-xs text-slate-600 space-y-1 w-44">
          <span className="font-medium">Return Reason</span>
          <select
            value={reasonInput}
            onChange={(e) => setReasonInput(e.target.value as ReturnOrder["reason"])}
            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
          >
            <option value="near_expiry">Near-Expiry Surplus</option>
            <option value="expired">Expired Stock</option>
            <option value="recall">Regulatory Recall</option>
            <option value="temperature_excursion">Thermal Excursion</option>
            <option value="packaging_damage">Packaging Damage</option>
          </select>
        </label>
        <label className="text-xs text-slate-600 space-y-1 flex-1 min-w-[180px]">
          <span className="font-medium">Notes / Justification</span>
          <input
            type="text"
            value={notesInput}
            onChange={(e) => setNotesInput(e.target.value)}
            placeholder="Optional QA or courier note"
            className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded"
          />
        </label>
        <div className="flex items-center gap-2">
          <button
            type="submit"
            className="px-3.5 py-1.5 text-xs font-medium bg-[#0f766e] text-white rounded hover:bg-[#115e59] cursor-pointer whitespace-nowrap"
          >
            Create RMA
          </button>
          <button
            type="button"
            onClick={handleQuickDisposal}
            className="px-3.5 py-1.5 text-xs font-medium bg-[#be123c] text-white rounded hover:bg-[#9f1239] cursor-pointer whitespace-nowrap"
          >
            Log Disposal
          </button>
        </div>
      </form>

      {/* Active Ledger List */}
      {subTab === "returns" ? (
        <div className="space-y-3">
          {returns.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-lg p-8 text-center text-sm text-slate-500">
              No return orders logged yet. Select a batch above to initiate an RMA.
            </div>
          ) : (
            returns.map((order) => {
              const idx = RETURN_STAGE_ORDER.indexOf(order.stage);
              const nextStage = idx >= 0 && idx < RETURN_STAGE_ORDER.length - 1 ? RETURN_STAGE_ORDER[idx + 1] : null;
              return (
                <div key={order.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 font-mono">
                        <span className="font-semibold text-slate-900">{order.rmaNumber}</span>
                        <span>·</span>
                        <span>{order.batchNumber}</span>
                        <span>·</span>
                        <span>{order.trackingCode}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-0.5">{order.drugName}</h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {order.quantityUnits} units · {order.manufacturer} · Est. Credit{" "}
                        <span className="font-mono font-semibold text-[#0f766e]">
                          {formatCurrency(order.estimatedCreditUsd)}
                        </span>{" "}
                        · Reason: {order.reason.replace(/_/g, " ")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {nextStage && (
                        <button
                          onClick={() => onAdvanceReturn(order.id, nextStage)}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                        >
                          Advance → {RETURN_STAGE_LABEL[nextStage]}
                        </button>
                      )}
                      {order.stage === "requested" && (
                        <button
                          onClick={() => onAdvanceReturn(order.id, "rejected")}
                          className="px-2.5 py-1.5 text-xs font-medium text-[#be123c] border border-rose-200 rounded hover:bg-rose-50 cursor-pointer whitespace-nowrap"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Stepper track */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1">
                    {RETURN_STAGE_ORDER.map((stage, i) => {
                      const reached = idx >= i && order.stage !== "rejected";
                      return (
                        <div
                          key={stage}
                          className={`text-[11px] pt-1.5 border-t-2 ${
                            reached
                              ? "border-[#0f766e] text-slate-900 font-medium"
                              : "border-slate-200 text-slate-400"
                          }`}
                        >
                          {RETURN_STAGE_LABEL[stage]}
                        </div>
                      );
                    })}
                  </div>

                  <p className="text-xs text-slate-500">
                    {order.notes}
                    {order.approvedBy && <> · Approved by: <span className="text-slate-700 font-medium">{order.approvedBy}</span></>}
                  </p>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {disposals.length === 0 ? (
            <div className="bg-white border border-dashed border-slate-300 rounded-lg p-8 text-center text-sm text-slate-500">
              No disposal manifests recorded yet.
            </div>
          ) : (
            disposals.map((manifest) => {
              const meta = getWasteClassMeta(manifest.wasteClass);
              const idx = DISPOSAL_STAGE_ORDER.indexOf(manifest.stage);
              const nextStage = idx >= 0 && idx < DISPOSAL_STAGE_ORDER.length - 1 ? DISPOSAL_STAGE_ORDER[idx + 1] : null;
              return (
                <div key={manifest.id} className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
                        <span className="font-semibold text-slate-900">{manifest.manifestNumber}</span>
                        <span>·</span>
                        <span>{manifest.batchNumber}</span>
                        <span>·</span>
                        <span>{meta.binColor}</span>
                      </div>
                      <h3 className="text-base font-semibold text-slate-900 mt-0.5">{manifest.drugName}</h3>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {meta.label} · {manifest.quantityUnits} units ({manifest.weightKg} kg) ·{" "}
                        {manifest.destructionMethod} (<span className="font-mono">{manifest.kilnTempC} °C</span>)
                      </p>
                    </div>
                    {nextStage && (
                      <button
                        onClick={() => onAdvanceDisposal(manifest.id, nextStage)}
                        className="px-3 py-1.5 text-xs font-medium bg-[#be123c] text-white rounded hover:bg-[#9f1239] cursor-pointer whitespace-nowrap"
                      >
                        Advance → {DISPOSAL_STAGE_LABEL[nextStage]}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
                    {DISPOSAL_STAGE_ORDER.map((stage, i) => (
                      <div
                        key={stage}
                        className={`text-[11px] pt-1.5 border-t-2 ${
                          idx >= i
                            ? "border-[#be123c] text-slate-900 font-medium"
                            : "border-slate-200 text-slate-400"
                        }`}
                      >
                        {DISPOSAL_STAGE_LABEL[stage]}
                      </div>
                    ))}
                  </div>

                  <p className="text-xs text-slate-500">
                    Facility: <span className="text-slate-700">{manifest.facilityName}</span> · Witness:{" "}
                    <span className="text-slate-700">{manifest.witnessName}</span> · Framework: {meta.regulation}
                    {manifest.certifiedAt && <> · Certified {manifest.certifiedAt}</>}
                  </p>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
