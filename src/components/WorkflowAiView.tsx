import { useState } from "react";
import {
  Copy,
  Check,
  Bot,
  AlertTriangle,
  ExternalLink,
  BookOpen,
  ArrowRight,
  ThumbsUp,
  ThumbsDown,
} from "lucide-react";
import {
  AS_IS_STAGES,
  BPHARM_BRIEFING,
  DEFAULT_MERMAID_SOURCE,
  HACKATHON_SCRIPT,
  REAL_SIM_PLANNED_MATRIX,
  TO_BE_STAGES,
} from "../data/workflowSpecs";
import type {
  AgentResult,
  AuditLogEntry,
  MedicineBatch,
  PubMedArticle,
  UserRole,
} from "../types/pharma";
import { evaluateBatchRisk } from "../lib/pharmaMath";

interface WorkflowAiViewProps {
  batches: MedicineBatch[];
  auditLog: AuditLogEntry[];
  activeRole: UserRole;
  simulatedOffsetDays: number;
  onLogAudit: (entry: Omit<AuditLogEntry, "id" | "timestamp">) => void;
}

const AGENTS = [
  {
    id: "expiry_triage",
    name: "Expiry Triage Agent",
    desc: "Evaluates days-to-expiry, thermal excursions, and FEFO vs return urgency.",
  },
  {
    id: "reverse_logistics",
    name: "Reverse Logistics Agent",
    desc: "Recommends distributor RMA credit windows, cold-chain return freight, or reallocation.",
  },
  {
    id: "regulatory_disposal",
    name: "Regulatory Disposal Agent",
    desc: "Maps expired/cytotoxic/controlled stock to WHO & rotary-kiln incineration rules.",
  },
  {
    id: "stability_science",
    name: "Stability Science Agent",
    desc: "Explains chemical degradation pathways, Arrhenius kinetics, and ICH Q1A(R2) stress.",
  },
  {
    id: "literature_summary",
    name: "Literature Synthesis Agent",
    desc: "Synthesizes waste-reduction evidence and recommends verifiable PubMed queries.",
  },
];

export function WorkflowAiView({
  batches,
  auditLog,
  activeRole,
  simulatedOffsetDays,
  onLogAudit,
}: WorkflowAiViewProps) {
  const [sectionTab, setSectionTab] = useState<"workflow" | "agents" | "pubmed" | "briefing">("workflow");

  // Workflow diagram state
  const [wfMode, setWfMode] = useState<"to_be" | "as_is">("to_be");
  const [selectedStageId, setSelectedStageId] = useState<string>(TO_BE_STAGES[0].id);
  const [mermaidSource, setMermaidSource] = useState(DEFAULT_MERMAID_SOURCE);
  const [copied, setCopied] = useState(false);

  // Agentic AI state
  const [agentId, setAgentId] = useState("expiry_triage");
  const [selectedBatchId, setSelectedBatchId] = useState<string>(batches[0]?.id ?? "");
  const [agentQuery, setAgentQuery] = useState(
    "Analyze this batch for expiry risk, thermal excursion impact, and recommend the next safest pharmaceutical disposition."
  );
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentResponse, setAgentResponse] = useState<{
    agentId: string;
    model: string;
    generatedAt: string;
    result: AgentResult;
  } | null>(null);
  const [approvalStatus, setApprovalStatus] = useState<"pending" | "approved" | "rejected">("pending");

  // PubMed literature state
  const [pubmedQuery, setPubmedQuery] = useState("pharmaceutical waste disposal reverse logistics hospital pharmacy");
  const [pubmedLoading, setPubmedLoading] = useState(false);
  const [pubmedError, setPubmedError] = useState<string | null>(null);
  const [pubmedArticles, setPubmedArticles] = useState<PubMedArticle[] | null>(null);
  const [pubmedTotal, setPubmedTotal] = useState(0);

  // Briefing sub-tab
  const [briefingTab, setBriefingTab] = useState<"problem" | "matrix" | "script" | "audit">("problem");

  const activeToBeStage = TO_BE_STAGES.find((s) => s.id === selectedStageId) ?? TO_BE_STAGES[0];

  function copyMermaid() {
    navigator.clipboard?.writeText(mermaidSource).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  }

  async function runAgent(e: React.FormEvent) {
    e.preventDefault();
    setAgentLoading(true);
    setAgentError(null);
    setApprovalStatus("pending");

    const batch = batches.find((b) => b.id === selectedBatchId);
    const context = batch
      ? {
          batch,
          computedMetrics: evaluateBatchRisk(batch, simulatedOffsetDays),
          simulatedOffsetDays,
          actingRole: activeRole,
        }
      : { actingRole: activeRole, totalBatches: batches.length };

    try {
      const res = await fetch("/api/ai/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ agentId, query: agentQuery, context }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      setAgentResponse(json);
    } catch (err) {
      setAgentResponse(null);
      setAgentError(err instanceof Error ? err.message : "Failed to invoke AI agent.");
    } finally {
      setAgentLoading(false);
    }
  }

  async function searchPubMed(e?: React.FormEvent) {
    e?.preventDefault();
    if (!pubmedQuery.trim()) return;
    setPubmedLoading(true);
    setPubmedError(null);
    try {
      const res = await fetch(`/api/pubmed/search?query=${encodeURIComponent(pubmedQuery.trim())}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setPubmedArticles(json.articles);
      setPubmedTotal(json.totalMatches);
    } catch (err) {
      setPubmedArticles(null);
      setPubmedError(err instanceof Error ? err.message : "PubMed retrieval failed.");
    } finally {
      setPubmedLoading(false);
    }
  }

  function handleDecision(decision: "approved" | "rejected") {
    if (!agentResponse) return;
    setApprovalStatus(decision);
    onLogAudit({
      actor: activeRole,
      role: activeRole,
      action: decision === "approved" ? "AI Recommendation Approved" : "AI Recommendation Rejected",
      entityType: "ai_agent",
      entityId: `${agentResponse.agentId}/${selectedBatchId || "general"}`,
      details: agentResponse.result.headline,
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Intelligent Workflow &amp; Agentic AI Console
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Sense → Understand → Predict → Decide → Act → Verify → Improve · Human-in-the-loop pharmaceutical decision engineering
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-md">
          {(
            [
              { id: "workflow", label: "Workflow Diagram" },
              { id: "agents", label: "AI Agents" },
              { id: "pubmed", label: "PubMed Literature" },
              { id: "briefing", label: "B.Pharm Briefing" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setSectionTab(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                sectionTab === t.id
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* 1. WORKFLOW DIAGRAM */}
      {sectionTab === "workflow" && (
        <div className="space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {wfMode === "to_be" ? "TO-BE Intelligent Reverse-Logistics Architecture" : "AS-IS Manual Conventional Pharmacy Workflow"}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any stage to inspect triggers, inputs, calculations, decision rules, and exception handling.
                </p>
              </div>

              <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
                <button
                  onClick={() => setWfMode("to_be")}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    wfMode === "to_be" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  TO-BE Intelligent
                </button>
                <button
                  onClick={() => setWfMode("as_is")}
                  className={`px-3 py-1 text-xs font-medium rounded cursor-pointer ${
                    wfMode === "as_is" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                  }`}
                >
                  AS-IS Manual
                </button>
              </div>
            </div>

            {wfMode === "to_be" ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
                  {TO_BE_STAGES.map((stage, i) => {
                    const active = stage.id === selectedStageId;
                    return (
                      <button
                        key={stage.id}
                        onClick={() => setSelectedStageId(stage.id)}
                        className={`relative text-left p-3 rounded-md border transition-colors cursor-pointer ${
                          active
                            ? "bg-slate-900 text-white border-slate-900"
                            : "bg-slate-50/70 text-slate-800 border-slate-200 hover:border-[#0f766e]"
                        }`}
                      >
                        <p className={`text-[10px] font-mono ${active ? "text-teal-300" : "text-[#0f766e]"}`}>
                          {stage.id} · {stage.phase}
                        </p>
                        <p className="text-xs font-semibold mt-1 leading-snug">{stage.title}</p>
                        {i < TO_BE_STAGES.length - 1 && (
                          <ArrowRight className="hidden lg:block w-3 h-3 text-slate-300 absolute -right-2 top-1/2 -translate-y-1/2 bg-white z-10" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {/* Stage specification inspector */}
                <div className="border-t border-slate-200 pt-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                  <div className="space-y-2.5">
                    <div>
                      <span className="font-semibold text-slate-900">Trigger: </span>
                      <span className="text-slate-600">{activeToBeStage.trigger}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Scientific Input: </span>
                      <span className="text-slate-600">{activeToBeStage.scientificInput}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Responsible Role: </span>
                      <span className="text-slate-600">{activeToBeStage.responsibleRole}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">AI / Automation: </span>
                      <span className="text-slate-600">{activeToBeStage.aiFunction}</span>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    <div>
                      <span className="font-semibold text-slate-900">Calculation: </span>
                      <span className="font-mono text-[11px] text-slate-700">{activeToBeStage.calculation}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Decision Rule: </span>
                      <span className="text-slate-600">{activeToBeStage.decisionRule}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-slate-900">Output &amp; Validation: </span>
                      <span className="text-slate-600">{activeToBeStage.output} ({activeToBeStage.validation})</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#be123c]">Exception Path: </span>
                      <span className="text-slate-600">{activeToBeStage.exceptionPath}</span>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {AS_IS_STAGES.map((st) => (
                  <div key={st.id} className="p-3.5 rounded-md border border-slate-200 bg-slate-50/70 space-y-1.5">
                    <p className="text-[11px] font-mono text-slate-500">{st.id} · {st.actor}</p>
                    <p className="text-sm font-semibold text-slate-900">{st.title}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">{st.painPoint}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Editable Mermaid Source */}
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Editable Mermaid Workflow Source</h2>
              <button
                onClick={copyMermaid}
                className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#0f766e]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? "Copied" : "Copy Source"}
              </button>
            </div>
            <textarea
              value={mermaidSource}
              onChange={(e) => setMermaidSource(e.target.value)}
              rows={9}
              className="w-full font-mono text-xs bg-slate-50 border border-slate-200 rounded p-3 text-slate-800 focus:outline-none focus:border-[#0f766e]"
              aria-label="Editable Mermaid workflow diagram source"
            />
          </div>
        </div>
      )}

      {/* 2. LIVE AGENTIC AI CONSOLE */}
      {sectionTab === "agents" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={runAgent} className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Bot className="w-4 h-4 text-[#0f766e]" />
              <h2 className="text-sm font-semibold text-slate-900">Specialized Pharmaceutical Agents</h2>
            </div>

            <div className="space-y-2">
              {AGENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => setAgentId(a.id)}
                  className={`w-full text-left p-2.5 rounded border text-xs transition-colors cursor-pointer ${
                    agentId === a.id
                      ? "bg-teal-50/60 border-[#0f766e] text-slate-900"
                      : "border-slate-200 text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <p className="font-semibold text-slate-900">{a.name}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5">{a.desc}</p>
                </button>
              ))}
            </div>

            <label className="block text-xs text-slate-600 space-y-1">
              <span className="font-medium">Attach Batch Context</span>
              <select
                value={selectedBatchId}
                onChange={(e) => setSelectedBatchId(e.target.value)}
                className="w-full px-2.5 py-1.5 text-sm border border-slate-300 rounded bg-white"
              >
                <option value="">General Facility Query (no batch)</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.drugName} ({b.batchNumber})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs text-slate-600 space-y-1">
              <span className="font-medium">Prompt / Scenario</span>
              <textarea
                value={agentQuery}
                onChange={(e) => setAgentQuery(e.target.value)}
                rows={3}
                className="w-full px-2.5 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0f766e]"
              />
            </label>

            <button
              type="submit"
              disabled={agentLoading}
              className="w-full py-2 text-xs font-medium bg-[#0f766e] text-white rounded hover:bg-[#115e59] disabled:opacity-50 cursor-pointer"
            >
              {agentLoading ? "Running Agent via Server..." : "Run Live Agent Analysis"}
            </button>
            <p className="text-[11px] text-slate-400">
              Server-side Gemini Interactions API · Human approval required before operational execution.
            </p>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-sm font-semibold text-slate-900">Structured Agent Output &amp; Human Gate</h2>
              {agentResponse && (
                <span className="text-[11px] font-mono text-slate-500">
                  {agentResponse.model} · {new Date(agentResponse.generatedAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            {agentError && (
              <div className="flex items-start gap-2 border border-rose-200 bg-rose-50 text-[#be123c] rounded p-3 text-xs">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{agentError}</span>
              </div>
            )}

            {!agentResponse && !agentLoading && !agentError && (
              <div className="border border-dashed border-slate-300 rounded p-8 text-center text-xs text-slate-500">
                Select a specialized agent, attach a medicine batch if needed, and run live analysis to receive structured pharmaceutical reasoning, regulatory rules, and human-approval checkpoints.
              </div>
            )}

            {agentLoading && (
              <div className="py-12 text-center text-sm text-slate-500">
                Invoking specialized agent on the server...
              </div>
            )}

            {agentResponse && !agentLoading && (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-mono text-[11px] text-[#0f766e]">
                      Risk Classification: {agentResponse.result.riskLevel} · Approval Required:{" "}
                      {agentResponse.result.humanApprovalRequired ? `Yes (${agentResponse.result.approvalRole})` : "Advisory"}
                    </p>
                    <h3 className="text-base font-semibold text-slate-900 mt-1">
                      {agentResponse.result.headline}
                    </h3>
                  </div>
                </div>

                <p className="text-sm text-slate-700 leading-relaxed">
                  {agentResponse.result.executiveAssessment}
                </p>

                <div className="space-y-2">
                  <p className="font-semibold text-slate-900">Recommended Actions</p>
                  {agentResponse.result.recommendedActions.map((act, i) => (
                    <div key={i} className="border border-slate-200 rounded p-3 bg-slate-50/50 space-y-1">
                      <div className="flex justify-between gap-2">
                        <span className="font-semibold text-slate-900">{i + 1}. {act.step}</span>
                        <span className="font-mono text-[10px] text-slate-500">{act.priority} · {act.owner}</span>
                      </div>
                      <p className="text-slate-600">{act.rationale}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <p className="font-semibold text-slate-900">Scientific / Regulatory Basis</p>
                    <p className="text-slate-600 mt-1">{agentResponse.result.scientificMechanismOrRule}</p>
                  </div>
                  <div>
                    <p className="font-semibold text-slate-900">Assumptions &amp; Limitations</p>
                    <ul className="list-disc pl-4 text-slate-600 mt-1 space-y-0.5">
                      {agentResponse.result.assumptionsAndLimitations.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="text-[11px] text-slate-500">
                  <strong>Verify Against:</strong> {agentResponse.result.evidenceReferences.join(" · ")} · Next Suggested Agent:{" "}
                  <span className="font-mono">{agentResponse.result.suggestedNextAgent}</span>
                </div>

                {/* Human-in-the-loop Gate */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200">
                  <span className="text-xs text-slate-600">
                    Human Verification Status:{" "}
                    <strong className={approvalStatus === "approved" ? "text-[#0f766e]" : approvalStatus === "rejected" ? "text-[#be123c]" : "text-slate-900"}>
                      {approvalStatus === "approved"
                        ? "Approved & Logged"
                        : approvalStatus === "rejected"
                        ? "Rejected & Logged"
                        : `Awaiting ${activeRole}`}
                    </strong>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleDecision("approved")}
                      disabled={approvalStatus === "approved"}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#0f766e] text-white rounded hover:bg-[#115e59] disabled:opacity-50 cursor-pointer"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" /> Approve to Audit Log
                    </button>
                    <button
                      onClick={() => handleDecision("rejected")}
                      disabled={approvalStatus === "rejected"}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#be123c] border border-rose-200 rounded hover:bg-rose-50 disabled:opacity-50 cursor-pointer"
                    >
                      <ThumbsDown className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. PUBMED LITERATURE */}
      {sectionTab === "pubmed" && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#0284c7]" />
                <h2 className="text-base font-semibold text-slate-900">NCBI PubMed Evidence Retrieval</h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Live E-utilities esearch + esummary · REAL verifiable PMIDs</p>
            </div>
            <form onSubmit={searchPubMed} className="flex items-center gap-2">
              <input
                value={pubmedQuery}
                onChange={(e) => setPubmedQuery(e.target.value)}
                placeholder="Search PubMed literature..."
                className="px-3 py-1.5 text-sm border border-slate-300 rounded w-64 sm:w-80 focus:outline-none focus:border-[#0284c7]"
              />
              <button
                type="submit"
                disabled={pubmedLoading}
                className="px-4 py-1.5 text-xs font-medium bg-slate-900 text-white rounded hover:bg-slate-800 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                {pubmedLoading ? "Searching..." : "Search PubMed"}
              </button>
            </form>
          </div>

          {pubmedError && (
            <div className="border border-rose-200 bg-rose-50 text-[#be123c] rounded p-3 text-xs">{pubmedError}</div>
          )}

          {!pubmedArticles && !pubmedLoading && !pubmedError && (
            <div className="border border-dashed border-slate-300 rounded p-8 text-center text-xs text-slate-500">
              Click <strong>Search PubMed</strong> to retrieve peer-reviewed literature on drug stability, pharmaceutical waste disposal, or hospital reverse logistics.
            </div>
          )}

          {pubmedArticles && !pubmedLoading && (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                {pubmedTotal.toLocaleString()} indexed PubMed results (showing top {pubmedArticles.length} most recent)
              </p>
              {pubmedArticles.length === 0 ? (
                <p className="text-sm text-slate-600 py-4">No articles matched that query.</p>
              ) : (
                pubmedArticles.map((art) => (
                  <div key={art.pmid} className="border border-slate-200 rounded p-4 space-y-1">
                    <div className="flex items-start justify-between gap-3">
                      <a
                        href={art.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-semibold text-slate-900 hover:text-[#0284c7] inline-flex items-start gap-1.5"
                      >
                        <span>{art.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 mt-1" />
                      </a>
                      <span className="font-mono text-[11px] text-slate-500 shrink-0">PMID {art.pmid}</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {art.authors || "Authors listed on PubMed"} · <span className="italic">{art.journal}</span> ({art.pubDate})
                    </p>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}

      {/* 4. B.PHARM BRIEFING & AUDIT LOG */}
      {sectionTab === "briefing" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-md w-fit">
            {(
              [
                { id: "problem", label: "Problem & Stakeholders" },
                { id: "matrix", label: "Real vs Simulated vs Planned" },
                { id: "script", label: "3-Min Hackathon Script" },
                { id: "audit", label: `Audit Log (${auditLog.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                onClick={() => setBriefingTab(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                  briefingTab === t.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {briefingTab === "problem" && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-6 text-sm">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Pharmaceutical Problem Statement</h2>
                <p className="text-slate-600 mt-1.5 leading-relaxed">{BPHARM_BRIEFING.problemSummary}</p>
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">Stakeholders &amp; Approval Gates</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-4">Role</th>
                        <th className="py-2 pr-4">Responsibility</th>
                        <th className="py-2">Approval Authority</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {BPHARM_BRIEFING.stakeholders.map((s) => (
                        <tr key={s.role}>
                          <td className="py-2.5 pr-4 font-semibold text-slate-900 whitespace-nowrap">{s.role}</td>
                          <td className="py-2.5 pr-4 text-slate-600">{s.responsibility}</td>
                          <td className="py-2.5 text-slate-600">{s.approval}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-100">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">Scientific Foundations</h3>
                  <ul className="list-disc pl-4 space-y-1.5 text-xs text-slate-600 leading-relaxed">
                    {BPHARM_BRIEFING.scientificFoundations.map((f, i) => (
                      <li key={i}>{f}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">Existing Solutions &amp; Gaps</h3>
                  <div className="space-y-2.5 text-xs">
                    {BPHARM_BRIEFING.existingSolutions.map((sol) => (
                      <div key={sol.name} className="border border-slate-200 rounded p-3 bg-slate-50/50">
                        <p className="font-semibold text-slate-900">{sol.name}</p>
                        <p className="text-slate-600 mt-0.5"><strong>Does:</strong> {sol.accomplishes}</p>
                        <p className="text-slate-600"><strong>Gap:</strong> {sol.limitation}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {briefingTab === "matrix" && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-3 px-4">Capability</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-4">Transparency Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {REAL_SIM_PLANNED_MATRIX.map((row) => (
                    <tr key={row.capability}>
                      <td className="py-3 px-4 font-medium text-slate-900">{row.capability}</td>
                      <td className={`py-3 px-3 font-mono font-semibold whitespace-nowrap ${
                        row.tier === "REAL" ? "text-[#0f766e]" : row.tier === "SIMULATED" ? "text-[#b45309]" : "text-slate-500"
                      }`}>
                        {row.tier}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{row.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {briefingTab === "script" && (
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              {HACKATHON_SCRIPT.map((item) => (
                <div key={item.time} className="pb-4 border-b border-slate-100 last:border-b-0 last:pb-0">
                  <div className="flex items-center gap-2 text-xs font-mono text-[#0f766e]">
                    <span>{item.time}</span>
                    <span>·</span>
                    <span className="font-sans font-semibold text-slate-900">{item.beat}</span>
                  </div>
                  <p className="text-sm text-slate-700 mt-1.5 leading-relaxed">{item.script}</p>
                </div>
              ))}
            </div>
          )}

          {briefingTab === "audit" && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-3">Actor / Role</th>
                    <th className="py-3 px-3">Action</th>
                    <th className="py-3 px-4">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLog.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                        {log.actor} <span className="text-slate-400">({log.role})</span>
                      </td>
                      <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">
                        <span className="font-mono text-[11px] text-slate-500 mr-1.5">{log.entityId}</span>
                        {log.details}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
