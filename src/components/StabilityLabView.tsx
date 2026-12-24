import { useMemo, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  Legend,
} from "recharts";
import { ExternalLink, AlertTriangle, RotateCcw } from "lucide-react";
import { MOLECULE_LIBRARY } from "../data/molecules";
import { MoleculeViewer3D } from "./MoleculeViewer3D";
import {
  arrheniusAccelerationFactor,
  computePredictedT90Days,
  simulateFirstOrderPotency,
} from "../lib/pharmaMath";
import type { PubChemResponse } from "../types/pharma";

export function StabilityLabView() {
  const [selectedMolId, setSelectedMolId] = useState(MOLECULE_LIBRARY[0].id);
  const molecule = MOLECULE_LIBRARY.find((m) => m.id === selectedMolId) ?? MOLECULE_LIBRARY[0];

  // Interactive What-If parameters
  const [storageTempC, setStorageTempC] = useState(molecule.recommendedTempC + 6);
  const [activationEnergy, setActivationEnergy] = useState(molecule.defaultEaKjMol);
  const [humidityRh, setHumidityRh] = useState(60);
  const [excursionHours, setExcursionHours] = useState(24);
  const [excursionTempC, setExcursionTempC] = useState(38);
  const [initialPotency, setInitialPotency] = useState(100);

  // Live PubChem verification for selected molecule
  const [verifiedData, setVerifiedData] = useState<PubChemResponse | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);

  function selectMolecule(id: string) {
    const mol = MOLECULE_LIBRARY.find((m) => m.id === id);
    if (!mol) return;
    setSelectedMolId(id);
    setStorageTempC(mol.recommendedTempC + 6);
    setActivationEnergy(mol.defaultEaKjMol);
    setVerifiedData(null);
    setVerifyError(null);
  }

  async function verifyInPubChem() {
    setVerifyLoading(true);
    setVerifyError(null);
    try {
      const apiQuery = molecule.name.split(" (")[0];
      const res = await fetch(`/api/pubchem/compound?name=${encodeURIComponent(apiQuery)}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
      setVerifiedData(json as PubChemResponse);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : "PubChem query failed");
    } finally {
      setVerifyLoading(false);
    }
  }

  const af = useMemo(
    () => arrheniusAccelerationFactor(activationEnergy, molecule.recommendedTempC, storageTempC),
    [activationEnergy, molecule.recommendedTempC, storageTempC]
  );

  const predictedT90 = useMemo(
    () =>
      computePredictedT90Days(
        molecule.defaultT90Days,
        molecule.recommendedTempC,
        storageTempC,
        activationEnergy,
        humidityRh
      ),
    [molecule.defaultT90Days, molecule.recommendedTempC, storageTempC, activationEnergy, humidityRh]
  );

  const potencySeries = useMemo(
    () =>
      simulateFirstOrderPotency({
        initialPotencyPct: initialPotency,
        referenceTempC: molecule.recommendedTempC,
        storageTempC,
        activationEnergyKjMol: activationEnergy,
        humidityRh,
        referenceT90Days: molecule.defaultT90Days,
        excursionHours,
        excursionTempC,
        durationDays: Math.min(1095, Math.max(365, molecule.defaultT90Days)),
        steps: 24,
      }),
    [initialPotency, molecule, storageTempC, activationEnergy, humidityRh, excursionHours, excursionTempC]
  );

  const arrheniusCurve = useMemo(() => {
    const temps = [5, 10, 15, 20, 25, 30, 35, 40, 45];
    return temps.map((tC) => {
      const factor = arrheniusAccelerationFactor(activationEnergy, molecule.recommendedTempC, tC);
      return {
        tempC: tC,
        invT: Number((1000 / (tC + 273.15)).toFixed(3)),
        lnAf: Number(Math.log(factor).toFixed(3)),
        af: Number(factor.toFixed(2)),
      };
    });
  }, [activationEnergy, molecule.recommendedTempC]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Stability Lab &amp; 3D Molecular Explorer
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            REAL Arrhenius first-order kinetics · SIMULATED illustrative degradation experiment (not validated ICH laboratory assay data)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-0.5 rounded-md">
          {MOLECULE_LIBRARY.map((mol) => (
            <button
              key={mol.id}
              onClick={() => selectMolecule(mol.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                mol.id === selectedMolId
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              {mol.name.split(" (")[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Top Split: 3D Molecular Viewer + Molecular Provenance / Degradation Pathway */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7">
          <MoleculeViewer3D molecule={molecule} />
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <p className="text-[11px] uppercase tracking-wider font-medium text-slate-500">
                API Chemical Profile · Conceptual Heavy-Atom Scaffold
              </p>
              <h2 className="text-lg font-bold text-slate-900 mt-0.5">{molecule.name}</h2>
              <p className="text-xs font-mono text-slate-500 mt-0.5">
                Formula: {molecule.formula} · MW: {molecule.molecularWeight} g/mol · PubChem CID: {molecule.pubchemCid}
              </p>
            </div>

            <div className="space-y-2.5 text-sm">
              <div>
                <p className="text-xs font-semibold text-slate-700">Primary Degradation Pathway</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{molecule.degradationPathway}</p>
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-700">GSP Storage Guidance</p>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{molecule.storageNote}</p>
              </div>
            </div>

            {verifyError && (
              <div className="flex items-start gap-2 text-xs text-[#be123c] bg-rose-50 border border-rose-200 rounded p-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{verifyError}</span>
              </div>
            )}

            {verifiedData && (
              <div className="bg-slate-50 border border-slate-200 rounded p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#0f766e]">Verified via PubChem (REAL)</span>
                  <a
                    href={verifiedData.recordUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[#0284c7] hover:underline"
                  >
                    CID {verifiedData.compound.cid} <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                <p className="font-mono text-[11px] text-slate-700 tabular-nums">
                  Exact Mass: {verifiedData.compound.exactMass ?? "N/A"} · XLogP: {verifiedData.compound.xLogP ?? "N/A"} · TPSA: {verifiedData.compound.tpsa ?? "N/A"} Å²
                </p>
                <p className="font-mono text-[10px] text-slate-500 break-all">
                  SMILES: {verifiedData.compound.canonicalSmiles}
                </p>
              </div>
            )}
          </div>

          <button
            onClick={verifyInPubChem}
            disabled={verifyLoading}
            className="w-full py-2 text-xs font-medium bg-slate-900 text-white rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition-colors"
          >
            {verifyLoading ? "Querying PubChem PUG REST..." : "Verify Live Descriptors via PubChem"}
          </button>
        </div>
      </div>

      {/* Bottom Split: What-If Parameter Controls + Real-Time Kinetic Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Parameter Controls */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-sm font-semibold text-slate-900">What-If Stability Parameters</h2>
            <button
              onClick={() => {
                setStorageTempC(molecule.recommendedTempC);
                setActivationEnergy(molecule.defaultEaKjMol);
                setHumidityRh(50);
                setExcursionHours(0);
                setExcursionTempC(30);
                setInitialPotency(100);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" /> Reset
            </button>
          </div>

          <div className="space-y-4 text-xs">
            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium text-slate-700">Storage Temperature</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{storageTempC} °C</span>
              </div>
              <input
                type="range"
                min={2}
                max={45}
                value={storageTempC}
                onChange={(e) => setStorageTempC(Number(e.target.value))}
                className="sci-slider w-full"
              />
              <span className="text-[11px] text-slate-400">Labeled reference: {molecule.recommendedTempC} °C</span>
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium text-slate-700">Activation Energy (Eₐ)</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{activationEnergy} kJ/mol</span>
              </div>
              <input
                type="range"
                min={60}
                max={115}
                value={activationEnergy}
                onChange={(e) => setActivationEnergy(Number(e.target.value))}
                className="sci-slider w-full"
              />
              <span className="text-[11px] text-slate-400">Typical small-molecule API range: 65–105 kJ/mol</span>
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium text-slate-700">Relative Humidity</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{humidityRh}% RH</span>
              </div>
              <input
                type="range"
                min={30}
                max={85}
                value={humidityRh}
                onChange={(e) => setHumidityRh(Number(e.target.value))}
                className="sci-slider w-full"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex justify-between">
                <span className="font-medium text-slate-700">Initial Assay Potency (C₀)</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{initialPotency.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                min={95}
                max={102}
                step={0.5}
                value={initialPotency}
                onChange={(e) => setInitialPotency(Number(e.target.value))}
                className="sci-slider w-full"
              />
            </label>

            <div className="pt-2 border-t border-slate-100 space-y-3">
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-medium text-slate-700">Acute Excursion Temp</span>
                  <span className="font-mono font-semibold text-[#c2410c] tabular-nums">{excursionTempC} °C</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={55}
                  value={excursionTempC}
                  onChange={(e) => setExcursionTempC(Number(e.target.value))}
                  className="sci-slider w-full"
                />
              </label>

              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-medium text-slate-700">Excursion Duration</span>
                  <span className="font-mono font-semibold text-[#c2410c] tabular-nums">{excursionHours} hrs</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={240}
                  step={6}
                  value={excursionHours}
                  onChange={(e) => setExcursionHours(Number(e.target.value))}
                  className="sci-slider w-full"
                />
              </label>
            </div>
          </div>

          {/* Calculated Outputs */}
          <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-200">
            <div>
              <p className="text-[11px] text-slate-500 uppercase">Arrhenius Factor</p>
              <p className="text-xl font-mono font-semibold text-slate-900 tabular-nums">{af.toFixed(2)}×</p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500 uppercase">Simulated t₉₀</p>
              <p className="text-xl font-mono font-semibold text-[#0f766e] tabular-nums">
                {predictedT90} <span className="text-xs font-normal text-slate-400">days</span>
              </p>
            </div>
          </div>
        </div>

        {/* Kinetic Charts */}
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  First-Order Assay Potency Decay Curve (C(t) = C₀·e⁻ᵏᵗ)
                </h2>
                <p className="text-xs text-slate-500">
                  Dashed threshold at 90.0% label claim (illustrative compendial stability limit)
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#b45309]">SIMULATED MODEL</span>
            </div>
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={potencySeries} margin={{ top: 10, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    label={{ value: "Months", position: "insideBottomRight", offset: -4, fontSize: 11, fill: "#64748b" }}
                  />
                  <YAxis
                    domain={[60, 104]}
                    tick={{ fontSize: 11, fill: "#64748b" }}
                    tickFormatter={(v) => `${v}%`}
                  />
                  <Tooltip
                    contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #cbd5e1" }}
                    formatter={(value: unknown, name: unknown) => [`${Number(value).toFixed(2)}%`, String(name)]}
                    labelFormatter={(label) => `Month ${label}`}
                  />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  <ReferenceLine y={90} stroke="#be123c" strokeDasharray="4 4" label={{ value: "t₉₀ (90%)", fontSize: 10, fill: "#be123c", position: "insideTopLeft" }} />
                  <Line type="monotone" dataKey="recommendedPct" name={`Ref (${molecule.recommendedTempC} °C)`} stroke="#0f766e" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="currentPct" name={`Simulated (${storageTempC} °C / ${humidityRh}% RH)`} stroke="#d97706" strokeWidth={2.5} dot={false} />
                  <Line type="monotone" dataKey="acceleratedIchPct" name="ICH Q1A (40 °C / 75% RH)" stroke="#64748b" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Arrhenius Linearity Plot: ln(k / k_ref) vs 1000 / T (K⁻¹)
                </h2>
                <p className="text-xs text-slate-500">
                  Slope equals −Eₐ / R ({(-activationEnergy / 8.3145).toFixed(2)} × 10³ K)
                </p>
              </div>
              <span className="text-[11px] font-mono text-[#0f766e]">REAL EQUATION</span>
            </div>
            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={arrheniusCurve} margin={{ top: 8, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="invT" tick={{ fontSize: 11, fill: "#64748b" }} label={{ value: "1000/T (K⁻¹)", position: "insideBottomRight", offset: -4, fontSize: 11, fill: "#64748b" }} />
                  <YAxis tick={{ fontSize: 11, fill: "#64748b" }} />
                  <Tooltip
                    contentStyle={{ fontSize: 12, borderRadius: 6, border: "1px solid #cbd5e1" }}
                    formatter={(value: unknown, name: unknown, props: { payload?: { tempC?: number; af?: number } }) => [
                      `${Number(value).toFixed(3)} (AF = ${props.payload?.af}× at ${props.payload?.tempC} °C)`,
                      String(name),
                    ]}
                  />
                  <Line type="monotone" dataKey="lnAf" name="ln(k / k_ref)" stroke="#0284c7" strokeWidth={2} dot={{ r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      {/* Scientific Interpretation & Disclaimer */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 text-xs text-slate-600 leading-relaxed">
        <strong className="text-slate-900">Scientific Interpretation:</strong> At{" "}
        <span className="font-mono text-slate-900">{storageTempC} °C</span> and{" "}
        <span className="font-mono text-slate-900">{humidityRh}% RH</span>, the Arrhenius equation predicts a{" "}
        <span className="font-mono font-semibold text-slate-900">{af.toFixed(2)}×</span> reaction rate acceleration relative to{" "}
        <span className="font-mono text-slate-900">{molecule.recommendedTempC} °C</span>, shifting the illustrative{" "}
        <em>t₉₀</em> shelf life from {molecule.defaultT90Days} days to approximately{" "}
        <span className="font-mono font-semibold text-[#0f766e]">{predictedT90} days</span>.{" "}
        <strong>Limitation:</strong> This simulation is an educational computational model—never use it to dispense expired medicines beyond the manufacturer&apos;s regulatory label without formal QA HPLC stability validation.
      </div>
    </div>
  );
}
