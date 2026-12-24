import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const app = express();
app.use(express.json({ limit: "1mb" }));

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

const AGENT_SYSTEM_INSTRUCTIONS: Record<string, string> = {
  expiry_triage:
    "You are the Expiry Triage Agent inside MedReturn AI, a pharmaceutical reverse-logistics and B.Pharm research workstation. Analyze pharmaceutical batch expiry horizons, storage temperature excursions, and turnover velocity using scientific caution. Distinguish clearly between labeled shelf-life rules, Arrhenius-based computational risk estimates, and confirmed stability assays. Never claim a batch is safe to extend beyond its manufacturer expiry date without formal regulatory/laboratory stability testing.",
  reverse_logistics:
    "You are the Reverse Logistics Agent inside MedReturn AI. Recommend optimal return pathways (FEFO reallocation, distributor RMA credit return, quarantine hold, or authorized disposal) based on remaining days to expiry, manufacturer credit window policies, cold-chain integrity, and stock value. Cite assumptions clearly and always mark human pharmacist/QA approval requirements.",
  regulatory_disposal:
    "You are the Regulatory Disposal Agent inside MedReturn AI. Provide structured guidance on safe, authorized pharmaceutical waste disposal referencing recognized frameworks such as WHO Guidelines for Safe Disposal of Unwanted Pharmaceuticals, Biomedical Waste Management principles (segregation, high-temperature rotary kiln incineration for cytotoxic/hazardous APIs, encapsulation/inertization, witnessed destruction for controlled substances), and GMP quarantine rules. Note jurisdiction-specific requirements must be verified with local drug control authorities.",
  stability_science:
    "You are the Stability Science Agent inside MedReturn AI. Explain drug chemical degradation pathways (hydrolysis, oxidation, photolysis, thermal denaturation for biologics), Arrhenius kinetics, ICH Q1A(R2) climatic zone storage conditions, and excipient/humidity effects at a level accurate for B.Pharm students and QA scientists. Clearly distinguish illustrative simulations from experimental HPLC/assay validation.",
  literature_summary:
    "You are the Scientific Literature Synthesis Agent inside MedReturn AI. Synthesize pharmaceutical waste reduction, reverse-logistics optimization, and drug stability concepts using evidence-grounded reasoning. Explicitly state knowledge limitations, avoid fabricating PMIDs or experimental statistics, and recommend exact PubMed search terms for further verification.",
};

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    timestamp: new Date().toISOString(),
  });
});

app.post("/api/ai/agent", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: "GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to run live AI agent analysis.",
    });
    return;
  }

  const { agentId, query, context } = req.body ?? {};
  const validAgentId = typeof agentId === "string" && agentId in AGENT_SYSTEM_INSTRUCTIONS ? agentId : "expiry_triage";
  const userQuery = typeof query === "string" ? query.trim().slice(0, 2000) : "";

  if (!userQuery) {
    res.status(400).json({ error: "Please provide a pharmaceutical query or batch scenario for analysis." });
    return;
  }

  const contextStr = context ? JSON.stringify(context).slice(0, 4000) : "No specific batch record attached.";

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      store: false,
      system_instruction: AGENT_SYSTEM_INSTRUCTIONS[validAgentId],
      input: `Task Request:\n${userQuery}\n\nAttached Workspace Context (JSON):\n${contextStr}\n\nRespond strictly in the requested JSON schema. Do not fabricate PMIDs, lab HPLC values, or guaranteed financial credit figures. Clearly flag what requires human pharmacist or QA verification.`,
      generation_config: {
        thinking_level: "low",
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            headline: { type: "string", description: "Concise 1-sentence scientific/operational summary." },
            riskLevel: {
              type: "string",
              description: "One of: LOW, MODERATE, HIGH, CRITICAL",
            },
            executiveAssessment: {
              type: "string",
              description: "Detailed scientific and operational analysis (2-4 sentences).",
            },
            recommendedActions: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  step: { type: "string" },
                  rationale: { type: "string" },
                  owner: { type: "string" },
                  priority: { type: "string" },
                },
                required: ["step", "rationale", "owner", "priority"],
              },
            },
            scientificMechanismOrRule: {
              type: "string",
              description: "Relevant pharmaceutical chemistry, stability, or regulatory principle.",
            },
            humanApprovalRequired: { type: "boolean" },
            approvalRole: { type: "string", description: "E.g., Licensed Pharmacist, QA Manager, Regulatory Officer." },
            assumptionsAndLimitations: {
              type: "array",
              items: { type: "string" },
            },
            evidenceReferences: {
              type: "array",
              items: { type: "string" },
              description: "Standard guidelines or databases to verify (e.g., ICH Q1A(R2), WHO 1999 Guidelines, PubChem, OpenFDA).",
            },
            suggestedNextAgent: { type: "string" },
          },
          required: [
            "headline",
            "riskLevel",
            "executiveAssessment",
            "recommendedActions",
            "scientificMechanismOrRule",
            "humanApprovalRequired",
            "approvalRole",
            "assumptionsAndLimitations",
            "evidenceReferences",
            "suggestedNextAgent",
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: "Gemini returned an empty response for this agent request." });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({ error: "Failed to parse structured JSON output from Gemini.", rawText });
      return;
    }

    res.json({
      agentId: validAgentId,
      model: "gemini-helium",
      source: "LIVE_GEMINI_INTERACTIONS_API",
      generatedAt: new Date().toISOString(),
      result: parsed,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unknown error invoking Gemini Interactions API.";
    res.status(502).json({
      error: `AI agent request failed: ${message}`,
    });
  }
});

app.get("/api/pubchem/compound", async (req, res) => {
  const rawName = typeof req.query.name === "string" ? req.query.name.trim() : "";
  if (!rawName || rawName.length > 100) {
    res.status(400).json({ error: "Provide a valid compound name (1–100 characters)." });
    return;
  }

  const encoded = encodeURIComponent(rawName);
  const endpoint = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encoded}/property/MolecularFormula,MolecularWeight,CanonicalSMILES,IUPACName,XLogP,HBondDonorCount,HBondAcceptorCount,TPSA,ExactMass/JSON`;

  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      res.status(response.status === 404 ? 404 : 502).json({
        error:
          response.status === 404
            ? `No PubChem record found for "${rawName}". Try a generic API name such as Amoxicillin or Aspirin.`
            : `PubChem upstream returned HTTP ${response.status}.`,
        source: "PubChem PUG REST API",
      });
      return;
    }

    const data = (await response.json()) as {
      PropertyTable?: {
        Properties?: Array<{
          CID: number;
          MolecularFormula?: string;
          MolecularWeight?: string | number;
          CanonicalSMILES?: string;
          IUPACName?: string;
          XLogP?: number;
          HBondDonorCount?: number;
          HBondAcceptorCount?: number;
          TPSA?: number;
          ExactMass?: string | number;
        }>;
      };
    };

    const prop = data.PropertyTable?.Properties?.[0];
    if (!prop) {
      res.status(404).json({ error: `PubChem returned no molecular properties for "${rawName}".` });
      return;
    }

    res.json({
      source: "PubChem PUG REST API (NCBI)",
      provenance: "REAL",
      retrievedAt: new Date().toISOString(),
      endpoint,
      recordUrl: `https://pubchem.ncbi.nlm.nih.gov/compound/${prop.CID}`,
      compound: {
        cid: prop.CID,
        queryName: rawName,
        molecularFormula: prop.MolecularFormula ?? "N/A",
        molecularWeight: prop.MolecularWeight !== undefined ? Number(prop.MolecularWeight) : null,
        exactMass: prop.ExactMass !== undefined ? Number(prop.ExactMass) : null,
        canonicalSmiles: prop.CanonicalSMILES ?? "N/A",
        iupacName: prop.IUPACName ?? "N/A",
        xLogP: prop.XLogP ?? null,
        hBondDonorCount: prop.HBondDonorCount ?? null,
        hBondAcceptorCount: prop.HBondAcceptorCount ?? null,
        tpsa: prop.TPSA ?? null,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    res.status(502).json({
      error: `Unable to reach PubChem PUG REST API: ${message}`,
      source: "PubChem PUG REST API",
    });
  }
});

app.get("/api/openfda/recalls", async (req, res) => {
  const rawSearch = typeof req.query.search === "string" ? req.query.search.trim() : "";
  const sanitized = rawSearch.replace(/[^a-zA-Z0-9\s-]/g, "").slice(0, 60);
  const queryClause = sanitized
    ? `product_description:"${sanitized}"+OR+reason_for_recall:"${sanitized}"`
    : `classification:("Class I"+OR+"Class II")`;
  const endpoint = `https://api.fda.gov/drug/enforcement.json?search=${encodeURIComponent(queryClause).replace(/%2B/g, "+")}&limit=8&sort=report_date:desc`;

  try {
    const response = await fetch(endpoint, {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      if (response.status === 404) {
        res.json({
          source: "OpenFDA Drug Enforcement API",
          provenance: "REAL",
          retrievedAt: new Date().toISOString(),
          endpoint,
          totalMatches: 0,
          results: [],
        });
        return;
      }
      res.status(502).json({
        error: `OpenFDA API returned HTTP ${response.status}.`,
        source: "OpenFDA Drug Enforcement API",
      });
      return;
    }

    const data = (await response.json()) as {
      meta?: { results?: { total?: number } };
      results?: Array<{
        recall_number?: string;
        product_description?: string;
        reason_for_recall?: string;
        classification?: string;
        status?: string;
        recalling_firm?: string;
        report_date?: string;
        code_info?: string;
        voluntary_mandated?: string;
        distribution_pattern?: string;
      }>;
    };

    res.json({
      source: "OpenFDA Drug Enforcement API",
      provenance: "REAL",
      retrievedAt: new Date().toISOString(),
      endpoint,
      totalMatches: data.meta?.results?.total ?? (data.results?.length ?? 0),
      results: (data.results ?? []).map((item) => ({
        recallNumber: item.recall_number ?? "N/A",
        productDescription: item.product_description ?? "N/A",
        reasonForRecall: item.reason_for_recall ?? "Not stated",
        classification: item.classification ?? "Unclassified",
        status: item.status ?? "Unknown",
        recallingFirm: item.recalling_firm ?? "Unknown",
        reportDate: item.report_date ?? "",
        codeInfo: item.code_info ?? "",
        voluntaryMandated: item.voluntary_mandated ?? "",
        distributionPattern: item.distribution_pattern ?? "",
      })),
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    res.status(502).json({
      error: `Unable to reach OpenFDA Drug Enforcement API: ${message}`,
      source: "OpenFDA Drug Enforcement API",
    });
  }
});

app.get("/api/pubmed/search", async (req, res) => {
  const rawQuery = typeof req.query.query === "string" ? req.query.query.trim() : "pharmaceutical waste disposal reverse logistics";
  const safeQuery = rawQuery.slice(0, 160);
  const searchUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(safeQuery)}&retmax=6&sort=date&retmode=json`;

  try {
    const searchRes = await fetch(searchUrl, {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: "application/json" },
    });

    if (!searchRes.ok) {
      res.status(502).json({ error: `PubMed E-utilities returned HTTP ${searchRes.status}.` });
      return;
    }

    const searchData = (await searchRes.json()) as {
      esearchresult?: { idlist?: string[]; count?: string };
    };
    const ids = searchData.esearchresult?.idlist ?? [];
    if (ids.length === 0) {
      res.json({
        source: "NCBI PubMed E-utilities API",
        provenance: "REAL",
        retrievedAt: new Date().toISOString(),
        query: safeQuery,
        totalMatches: 0,
        articles: [],
      });
      return;
    }

    const summaryUrl = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${ids.join(",")}&retmode=json`;
    const summaryRes = await fetch(summaryUrl, {
      signal: AbortSignal.timeout(10000),
      headers: { Accept: "application/json" },
    });

    if (!summaryRes.ok) {
      res.status(502).json({ error: `PubMed summary fetch returned HTTP ${summaryRes.status}.` });
      return;
    }

    const summaryData = (await summaryRes.json()) as {
      result?: Record<
        string,
        {
          uid?: string;
          title?: string;
          source?: string;
          pubdate?: string;
          authors?: Array<{ name?: string }>;
          volume?: string;
          pages?: string;
        }
      >;
    };

    const resultMap = summaryData.result ?? {};
    const articles = ids
      .map((id) => resultMap[id])
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry && entry.uid))
      .map((entry) => ({
        pmid: entry.uid ?? "",
        title: (entry.title ?? "Untitled").replace(/<\/?[^>]+(>|$)/g, ""),
        journal: entry.source ?? "PubMed Indexed Journal",
        pubDate: entry.pubdate ?? "",
        authors: (entry.authors ?? [])
          .slice(0, 4)
          .map((a) => a.name)
          .filter(Boolean)
          .join(", "),
        url: `https://pubmed.ncbi.nlm.nih.gov/${entry.uid}/`,
      }));

    res.json({
      source: "NCBI PubMed E-utilities API",
      provenance: "REAL",
      retrievedAt: new Date().toISOString(),
      query: safeQuery,
      totalMatches: Number(searchData.esearchresult?.count ?? articles.length),
      articles,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Network error";
    res.status(502).json({
      error: `Unable to reach NCBI PubMed API: ${message}`,
      source: "NCBI PubMed E-utilities API",
    });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distPath, "index.html"));
      });
    } else {
      app.get("*", (_req, res) => {
        res.status(500).send("Production build not found. Run npm run build first.");
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`MedReturn AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start MedReturn AI server:", err);
  process.exit(1);
});
