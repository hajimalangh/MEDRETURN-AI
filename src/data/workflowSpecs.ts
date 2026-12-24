export interface WorkflowStageSpec {
  id: string;
  phase: string;
  title: string;
  trigger: string;
  scientificInput: string;
  responsibleRole: string;
  aiFunction: string;
  calculation: string;
  decisionRule: string;
  output: string;
  validation: string;
  exceptionPath: string;
}

export const TO_BE_STAGES: WorkflowStageSpec[] = [
  {
    id: "WF-01",
    phase: "SENSE",
    title: "Batch & Thermal Ingestion",
    trigger: "Goods receipt, daily inventory snapshot, or cold-chain temperature excursion event.",
    scientificInput: "NDC, Batch #, Expiry Date, Storage Class, Quantity, Observed Temp (°C), Excursion Hours.",
    responsibleRole: "Logistics Coordinator / Store Pharmacist",
    aiFunction: "Automated anomaly tagging for near-expiry & temperature deviation batches.",
    calculation: "Days-to-expiry Δt = ExpiryDate − CurrentDate (adjusted for simulation offset).",
    decisionRule: "IF Δt ≤ 90 days OR TempExcursion > +2 °C above labeled max THEN flag for Understand stage.",
    output: "Structured batch telemetry record placed on active monitoring ledger.",
    validation: "Schema validation: positive quantity, valid ISO expiry date, known waste class.",
    exceptionPath: "Reject malformed entry; route manual override to Chief Pharmacist.",
  },
  {
    id: "WF-02",
    phase: "UNDERSTAND",
    title: "Chemical & Recall Enrichment",
    trigger: "Flagged batch or manual investigator query.",
    scientificInput: "Generic API name, manufacturer, dosage form, batch lot identifier.",
    responsibleRole: "B.Pharm Analyst / QA Analyst",
    aiFunction: "Live retrieval from PubChem PUG REST (molecular descriptors) & OpenFDA Drug Enforcement API.",
    calculation: "Lipinski/physicochemical summary (MW, XLogP, TPSA) & recall match classification (Class I/II/III).",
    decisionRule: "IF active Class I/II recall matches drug/lot THEN immediate Quarantine escalation.",
    output: "Enriched dossier combining chemical stability profile and regulatory status.",
    validation: "Explicit provenance stamped (REAL API source + UTC timestamp); offline fallback messaging.",
    exceptionPath: "If upstream API times out, mark dossier as Unverified and require manual check.",
  },
  {
    id: "WF-03",
    phase: "PREDICT",
    title: "Arrhenius Stability & Risk Modeling",
    trigger: "Daily risk refresh or What-If excursion simulation.",
    scientificInput: "Activation energy Ea (kJ/mol), labeled T_ref (°C), observed T_obs (°C), humidity (% RH), monthly demand.",
    responsibleRole: "Stability Science Engine (Computational)",
    aiFunction: "AI-assisted interpretation via Stability Science Agent explaining degradation mechanism.",
    calculation: "AF = exp((Ea/R)·(1/T_ref − 1/T_obs)); First-order C(t) = C0·exp(−k·t); SurplusUnits = Qty − Demand·t_eff.",
    decisionRule: "Composite Risk Index 0–100 → SAFE (<25), WATCH (25–44), HIGH (45–69), CRITICAL (≥70), EXPIRED (≤0d).",
    output: "Predicted t90 curve, surplus value at risk ($), and expected distributor credit ($).",
    validation: "Transparency label distinguishes illustrative Ea parameters from validated ICH Q1A dossiers.",
    exceptionPath: "Model never overrides manufacturer expiry date; flags batch for QA stability assay review.",
  },
  {
    id: "WF-04",
    phase: "DECIDE",
    title: "Multi-Agent Triage & Approval Gate",
    trigger: "Batch reaches HIGH, CRITICAL, EXPIRED, or Recall status.",
    scientificInput: "Risk score, credit policy window, cold-chain integrity, waste classification.",
    responsibleRole: "Chief Pharmacist / QA Manager",
    aiFunction: "Expiry Triage, Reverse Logistics, & Regulatory Disposal Agents generate structured JSON plan.",
    calculation: "Net Recovery = ExpectedCredit − HandlingCost vs. DisposalCost.",
    decisionRule: "IF creditWindow active & non-recalled → Initiate RMA; IF expired/cytotoxic/controlled → Quarantine & Dispose.",
    output: "Human-approvable triage decision (Dispense FEFO, Reallocate, Initiate RMA, or Dispose).",
    validation: "Mandatory human sign-off flag for controlled substances, biologics, and cytotoxic waste.",
    exceptionPath: "Rejected AI recommendation returns to QA hold with logged rationale.",
  },
  {
    id: "WF-05",
    phase: "ACT",
    title: "3D Quarantine, RMA & Reverse Freight",
    trigger: "Approved return or disposal disposition.",
    scientificInput: "RMA #, approved quantity, carrier tracking, thermal packaging spec, waste bin category.",
    responsibleRole: "Logistics Coordinator",
    aiFunction: "Automated manifest drafting & real-time 3D Digital Twin zone relocation.",
    calculation: "Estimated waste mass (kg) & rotary kiln target temperature (850–1100 °C).",
    decisionRule: "Stage progression: Requested → Pharmacist Verified → QA Approved → In Transit → Received/Settled.",
    output: "Active RMA tracking record or segregated Hazardous Disposal Manifest.",
    validation: "All stage transitions require timestamped actor attribution.",
    exceptionPath: "Damaged-in-transit return routes back to Disposal Manifest workflow.",
  },
  {
    id: "WF-06",
    phase: "VERIFY",
    title: "Credit Reconciliation & Destruction Cert",
    trigger: "Manufacturer receipt confirmation or TSDF Certificate of Destruction.",
    scientificInput: "Credit memo amount, destruction certificate ID, witness signature.",
    responsibleRole: "Regulatory Officer / QA Manager",
    aiFunction: "Compliance checklist verification against WHO & Biomedical Waste principles.",
    calculation: "Recovered Value Rate (%) = ActualCredit / ValueAtRisk × 100.",
    decisionRule: "Close loop only after witness sign-off (dual-witness mandatory for Schedule II controlled drugs).",
    output: "Immutable-style audit log record and downloadable CSV ledger.",
    validation: "Cross-check batch ID, unit count, and final disposition status.",
    exceptionPath: "Discrepancy triggers deviation investigation entry in audit trail.",
  },
  {
    id: "WF-07",
    phase: "IMPROVE",
    title: "Demand & Procurement Feedback Loop",
    trigger: "Monthly/quarterly expiry & return cycle review.",
    scientificInput: "Historical expiry losses, excursion patterns, slow-moving NDC list, credit recovery ratios.",
    responsibleRole: "Chief Pharmacist / Academic Researcher",
    aiFunction: "Literature Synthesis Agent queries PubMed evidence for waste-reduction interventions.",
    calculation: "Wastage Reduction KPI & FEFO compliance trend across storage zones.",
    decisionRule: "Adjust reorder par levels for batches with StockCover > 180 days & short shelf life.",
    output: "Updated safety-stock thresholds and preventive CAPA recommendations.",
    validation: "Quarterly review by pharmacy & therapeutics (P&T) committee.",
    exceptionPath: "Unresolved recurring thermal excursions trigger HVAC/cold-room hardware audit.",
  },
];

export const AS_IS_STAGES = [
  {
    id: "AS-01",
    title: "Manual Shelf Walkthroughs",
    actor: "Pharmacy Technician",
    painPoint: "Physical label checks occur monthly; hidden back-of-shelf cartons slip past FEFO rotation.",
  },
  {
    id: "AS-02",
    title: "Spreadsheet Expiry Lists",
    actor: "Inventory Clerk",
    painPoint: "Static Excel sheets ignore cold-chain temperature excursions and demand turnover velocity.",
  },
  {
    id: "AS-03",
    title: "Fragmented Recall Checking",
    actor: "Pharmacist",
    painPoint: "FDA/regulatory recall notices are checked manually by email rather than linked to batch NDCs.",
  },
  {
    id: "AS-04",
    title: "Missed Credit Return Windows",
    actor: "Store Manager",
    painPoint: "Returns initiated after the 30–90 day distributor credit deadline result in 100% financial write-off.",
  },
  {
    id: "AS-05",
    title: "Ad-Hoc Waste Segregation",
    actor: "Hospital Support Staff",
    painPoint: "Risk of mixing cytotoxic, controlled, and non-hazardous expired stock without digital manifests.",
  },
  {
    id: "AS-06",
    title: "Reactive Write-Offs",
    actor: "Procurement Lead",
    painPoint: "No closed-loop feedback to procurement, causing repeated over-ordering of slow-moving SKUs.",
  },
];

export const DEFAULT_MERMAID_SOURCE = `flowchart LR
  S["1. SENSE\\nBatch, Expiry & Temp Telemetry"] --> U["2. UNDERSTAND\\nPubChem + OpenFDA Recalls"]
  U --> P["3. PREDICT\\nArrhenius Kinetics & Risk Index"]
  P --> D{"4. DECIDE\\nAI Triage + QA Gate"}
  D -->|Eligible & Active| FEFO["Dispense FEFO / Reallocate"]
  D -->|Surplus Near-Expiry| RMA["5a. ACT: RMA Reverse Freight"]
  D -->|Expired / Cytotoxic / Recall| DISP["5b. ACT: Quarantine & Disposal Manifest"]
  RMA --> V["6. VERIFY\\nCredit Memo & Audit Log"]
  DISP --> V
  V -->|Cert of Destruction / Deviation| I["7. IMPROVE\\nProcurement Par Levels & PubMed CAPA"]
  I -.Feedback Loop.-> S`;

export const REAL_SIM_PLANNED_MATRIX = [
  {
    capability: "Arrhenius Acceleration Factor & First-Order Decay Math",
    tier: "REAL",
    detail: "Exact physical-chemistry equations (R = 8.314 J/mol·K, C(t) = C0·exp(-k·t), t90) executed transparently in TypeScript.",
  },
  {
    capability: "PubChem PUG REST Molecular Retrieval",
    tier: "REAL",
    detail: "Live server-side HTTPS proxy fetching CID, formula, MW, SMILES, XLogP, TPSA, and H-bond counts from NCBI.",
  },
  {
    capability: "OpenFDA Drug Enforcement Recall Retrieval",
    tier: "REAL",
    detail: "Live server-side proxy querying real Class I/II/III pharmaceutical recalls and market withdrawals.",
  },
  {
    capability: "NCBI PubMed Literature Search",
    tier: "REAL",
    detail: "Live E-utilities esearch + esummary retrieval returning verifiable PMIDs and direct PubMed links.",
  },
  {
    capability: "Gemini Interactions API Multi-Agent Triage",
    tier: "REAL",
    detail: "Server-side structured JSON reasoning using gemini-helium with mandatory human-approval gating.",
  },
  {
    capability: "Client-Side Persistent Ledger & CSV Export",
    tier: "REAL",
    detail: "Interactive CRUD for batches, RMA returns, disposal manifests, and audit trail saved in browser localStorage.",
  },
  {
    capability: "3D Pharmacy Depot Digital Twin & 3D Molecular Explorer",
    tier: "SIMULATED",
    detail: "Real Three.js WebGL PBR rendering displaying illustrative pharmacy inventory and conceptual heavy-atom 3D scaffolds.",
  },
  {
    capability: "Default Inventory Batches & Ea Reference Values",
    tier: "SIMULATED",
    detail: "Synthetic hospital pharmacy dataset for B.Pharm demonstration; individual Ea values are educational estimates, not validated ICH dossiers.",
  },
  {
    capability: "Humidity Stress Multiplier & Financial Credit Defaults",
    tier: "SIMULATED",
    detail: "Transparent illustrative multipliers; actual drug stability and distributor credits require product dossiers and contracts.",
  },
  {
    capability: "IoT Cold-Chain Sensor MQTT / LoRaWAN Telemetry",
    tier: "PLANNED",
    detail: "Future integration with physical 2–8 °C vaccine/biologic fridge loggers streaming real-time thermal excursions.",
  },
  {
    capability: "Hospital ERP / WMS / GS1 Barcode EDI Sync",
    tier: "PLANNED",
    detail: "Bi-directional HL7/FHIR and GS1-128 2D DataMatrix scanner integration with multi-user PostgreSQL RBAC.",
  },
  {
    capability: "Regulatory E-Manifest & HPLC Assay Attachment Pipeline",
    tier: "PLANNED",
    detail: "Direct digital filing to authorized TSDF waste portals and laboratory stability test verification uploads.",
  },
];

export const HACKATHON_SCRIPT = [
  {
    time: "0:00 – 0:30",
    beat: "The Pharmaceutical Problem",
    script:
      "Every year, pharmacies and hospitals lose millions to expired stock—and worse, mishandled returns or temperature excursions threaten patient safety and contaminate ecosystems. Manual Excel expiry checks miss thermal stress and distributor credit windows. MedReturn AI turns passive shelves into an intelligent pharmaceutical reverse-logistics workstation following Sense → Understand → Predict → Decide → Act → Verify → Improve.",
  },
  {
    time: "0:30 – 1:15",
    beat: "Interactive 3D Digital Twin",
    script:
      "In the 3D Twin view, inspect our GMP depot—Ambient racks, the Cold-Chain glass vault (2–8 °C), the Quarantine bay, and the Authorized Disposal zone with color-coded hazardous waste drums. Drag the Time Scrubber forward 90 days to watch cartons dynamically transition from Safe to Near-Expiry to Expired. Click any carton—like Insulin Glargine—to see its Arrhenius excursion loss and immediately initiate a return.",
  },
  {
    time: "1:15 – 2:00",
    beat: "Real Scientific APIs & Stability Lab",
    script:
      "Open Inventory to run live PubChem chemical lookup and OpenFDA drug recall enforcement checks right alongside batch records. Then step into the Stability Lab to rotate the 3D molecular core of Aspirin or Amoxicillin while adjusting temperature, humidity, and activation energy Ea to compare normal storage against ICH Q1A accelerated decay (40 °C / 75% RH)—with transparent labeling separating real equations from illustrative simulations.",
  },
  {
    time: "2:00 – 2:40",
    beat: "Agentic AI & Closed-Loop Disposal",
    script:
      "In Workflow & AI, invoke our specialized Expiry Triage or Regulatory Disposal Agent powered by the server-side Gemini Interactions API. It generates structured, human-gated recommendations with explicit assumptions and guidelines—never bypassing pharmacist sign-off. Approve it into the Audit Trail, advance the RMA shipment through Returns & Disposal, or generate a rotary-kiln incineration manifest and export CSV.",
  },
  {
    time: "2:40 – 3:00",
    beat: "Impact & Scientific Honesty",
    script:
      "By combining transparent chemical kinetics, live FDA/PubChem/PubMed APIs, 3D spatial triage, and human-verified agentic workflows, MedReturn AI cuts avoidable wastage, recovers distributor credit value, and safeguards authorized pharmaceutical destruction—designed to be immediately intuitive for B.Pharm students and rigorous enough for QA discussions.",
  },
];

export const BPHARM_BRIEFING = {
  problemSummary:
    "Pharmaceutical products are chemically labile, regulated assets with finite labeled shelf lives. Conventional pharmacies track expiry via periodic manual shelf checks and static spreadsheets, ignoring cumulative thermal excursions (especially for biologics and β-lactam antibiotics), manufacturer return credit windows (typically 30–90 days pre-expiry), and hazardous waste segregation rules. This creates financial write-offs, risk of dispensing degraded or recalled medicines, and improper environmental disposal leading to antimicrobial resistance (AMR) and ecotoxicity.",
  stakeholders: [
    {
      role: "Chief Pharmacist",
      responsibility: "FEFO dispensing oversight, controlled substance destruction witnessing, final return authorization.",
      approval: "Mandatory for Schedule II–V destruction & urgent recalls",
    },
    {
      role: "QA / Stability Manager",
      responsibility: "Temperature excursion evaluation, quarantine release/hold decisions, CAPA review.",
      approval: "Mandatory for excursion triage & RMA sign-off",
    },
    {
      role: "Logistics Coordinator",
      responsibility: "Batch receiving, cold-chain gel-pack return staging, freight tracking, physical zone transfer.",
      approval: "Executes approved movements & manifest dispatch",
    },
    {
      role: "Regulatory Officer",
      responsibility: "Biomedical waste segregation compliance, rotary kiln Certificates of Destruction, recall audits.",
      approval: "Signs TSDF hazardous disposal manifests",
    },
    {
      role: "B.Pharm Student / Researcher",
      responsibility: "Arrhenius kinetics modeling, 3D molecular stability study, PubMed literature synthesis.",
      approval: "Read/simulation access with educational provenance",
    },
  ],
  scientificFoundations: [
    "Chemical Kinetics & Stability: First-order degradation rate C(t) = C0·e^(−k·t) and Arrhenius temperature dependence k(T) = A·e^(−Ea/RT).",
    "ICH Q1A(R2) Climatic Guidelines: Long-term vs. accelerated (40 °C / 75% RH) stability testing rationale for pharmaceutical shelf life.",
    "Pharmaceutical Degradation Mechanisms: Ester hydrolysis (aspirin), β-lactam ring opening (amoxicillin), amide hydrolysis/oxidation (paracetamol), protein aggregation (insulin/mAbs).",
    "Good Storage & Distribution Practice (GSP/GDP): First-Expired, First-Out (FEFO) inventory control, cold-chain 2–8 °C qualification, physical quarantine.",
    "Safe Pharmaceutical Disposal (WHO 1999 & BMW Principles): Waste categorization, high-temperature rotary kiln incineration (≥1050–1100 °C) for cytotoxic/pharmaceutical hazardous waste, witnessed destruction of controlled substances.",
  ],
  existingSolutions: [
    {
      name: "Manual Excel / Register Logs",
      accomplishes: "Low-cost batch date recording.",
      limitation: "No thermal kinetics, no real-time FDA recall alerts, high human error, zero audit trail.",
    },
    {
      name: "Standard Pharmacy POS / ERP",
      accomplishes: "Billing and stock quantity deduction.",
      limitation: "Weak reverse-logistics lifecycle, rarely visualizes spatial quarantine zones or chemical stability science.",
    },
    {
      name: "Third-Party Reverse Distributors",
      accomplishes: "Handles physical return pickup & credit processing.",
      limitation: "Black-box credit recovery, disconnected from pharmacy floor FEFO prevention and B.Pharm education.",
    },
  ],
};
