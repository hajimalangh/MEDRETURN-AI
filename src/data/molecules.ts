export interface AtomData {
  element: "C" | "H" | "O" | "N" | "S" | "Cl" | "F";
  x: number;
  y: number;
  z: number;
  label: string;
}

export interface BondData {
  a: number;
  b: number;
  order: 1 | 2 | 3;
}

export interface MoleculeSpec {
  id: string;
  name: string;
  formula: string;
  molecularWeight: number;
  pubchemCid: number;
  degradationPathway: string;
  storageNote: string;
  defaultEaKjMol: number;
  defaultT90Days: number;
  recommendedTempC: number;
  atoms: AtomData[];
  bonds: BondData[];
}

export const CPK_COLORS: Record<AtomData["element"], number> = {
  C: 0x334155,
  H: 0xe2e8f0,
  O: 0xdc2626,
  N: 0x2563eb,
  S: 0xd97706,
  Cl: 0x16a34a,
  F: 0x0ea5e9,
};

export const ATOM_RADII: Record<AtomData["element"], number> = {
  C: 0.32,
  H: 0.19,
  O: 0.29,
  N: 0.30,
  S: 0.38,
  Cl: 0.37,
  F: 0.27,
};

/**
 * Representative 3D heavy-atom conceptual coordinates for educational inspection.
 * Always fetch live authoritative physicochemical descriptors from PubChem PUG REST
 * via the "Verify via PubChem" button inside the Stability Lab.
 */
export const MOLECULE_LIBRARY: MoleculeSpec[] = [
  {
    id: "aspirin",
    name: "Acetylsalicylic Acid (Aspirin)",
    formula: "C9H8O4",
    molecularWeight: 180.16,
    pubchemCid: 2244,
    degradationPathway: "Ester hydrolysis → Salicylic acid + Acetic acid (moisture & heat accelerated)",
    storageNote: "Store below 25 °C in tightly closed moisture-barrier blister packs.",
    defaultEaKjMol: 76,
    defaultT90Days: 730,
    recommendedTempC: 22,
    atoms: [
      { element: "C", x: -1.4, y: 0.0, z: 0.0, label: "C1 (aromatic)" },
      { element: "C", x: -0.7, y: 1.21, z: 0.0, label: "C2 (aromatic)" },
      { element: "C", x: 0.7, y: 1.21, z: 0.0, label: "C3 (aromatic)" },
      { element: "C", x: 1.4, y: 0.0, z: 0.0, label: "C4 (aromatic)" },
      { element: "C", x: 0.7, y: -1.21, z: 0.0, label: "C5 (aromatic)" },
      { element: "C", x: -0.7, y: -1.21, z: 0.0, label: "C6 (aromatic)" },
      { element: "C", x: -1.45, y: 2.52, z: 0.15, label: "C7 (carboxyl)" },
      { element: "O", x: -2.65, y: 2.65, z: 0.2, label: "O8 (=O)" },
      { element: "O", x: -0.7, y: 3.62, z: 0.25, label: "O9 (-OH)" },
      { element: "O", x: -2.78, y: -0.02, z: -0.08, label: "O10 (ester)" },
      { element: "C", x: -3.55, y: -1.15, z: 0.35, label: "C11 (acetyl carbonyl)" },
      { element: "O", x: -3.12, y: -2.18, z: 0.78, label: "O12 (acetyl =O)" },
      { element: "C", x: -5.02, y: -0.95, z: 0.18, label: "C13 (methyl)" },
    ],
    bonds: [
      { a: 0, b: 1, order: 2 },
      { a: 1, b: 2, order: 1 },
      { a: 2, b: 3, order: 2 },
      { a: 3, b: 4, order: 1 },
      { a: 4, b: 5, order: 2 },
      { a: 5, b: 0, order: 1 },
      { a: 1, b: 6, order: 1 },
      { a: 6, b: 7, order: 2 },
      { a: 6, b: 8, order: 1 },
      { a: 0, b: 9, order: 1 },
      { a: 9, b: 10, order: 1 },
      { a: 10, b: 11, order: 2 },
      { a: 10, b: 12, order: 1 },
    ],
  },
  {
    id: "paracetamol",
    name: "Acetaminophen (Paracetamol)",
    formula: "C8H9NO2",
    molecularWeight: 151.16,
    pubchemCid: 1983,
    degradationPathway: "Amide hydrolysis → p-Aminophenol (toxic impurity) + oxidative discoloration",
    storageNote: "Protect from light and humidity; controlled room temperature 15–25 °C.",
    defaultEaKjMol: 75,
    defaultT90Days: 900,
    recommendedTempC: 22,
    atoms: [
      { element: "C", x: -1.4, y: 0.0, z: 0.0, label: "C1 (aromatic)" },
      { element: "C", x: -0.7, y: 1.21, z: 0.0, label: "C2 (aromatic)" },
      { element: "C", x: 0.7, y: 1.21, z: 0.0, label: "C3 (aromatic)" },
      { element: "C", x: 1.4, y: 0.0, z: 0.0, label: "C4 (aromatic)" },
      { element: "C", x: 0.7, y: -1.21, z: 0.0, label: "C5 (aromatic)" },
      { element: "C", x: -0.7, y: -1.21, z: 0.0, label: "C6 (aromatic)" },
      { element: "O", x: 2.78, y: 0.0, z: 0.0, label: "O7 (phenolic -OH)" },
      { element: "N", x: -2.8, y: 0.0, z: 0.08, label: "N8 (amide)" },
      { element: "C", x: -3.65, y: 1.08, z: -0.1, label: "C9 (carbonyl)" },
      { element: "O", x: -3.28, y: 2.25, z: -0.22, label: "O10 (=O)" },
      { element: "C", x: -5.12, y: 0.78, z: -0.05, label: "C11 (methyl)" },
    ],
    bonds: [
      { a: 0, b: 1, order: 2 },
      { a: 1, b: 2, order: 1 },
      { a: 2, b: 3, order: 2 },
      { a: 3, b: 4, order: 1 },
      { a: 4, b: 5, order: 2 },
      { a: 5, b: 0, order: 1 },
      { a: 3, b: 6, order: 1 },
      { a: 0, b: 7, order: 1 },
      { a: 7, b: 8, order: 1 },
      { a: 8, b: 9, order: 2 },
      { a: 8, b: 10, order: 1 },
    ],
  },
  {
    id: "metformin",
    name: "Metformin",
    formula: "C4H11N5",
    molecularWeight: 129.16,
    pubchemCid: 4091,
    degradationPathway: "Biguanide hydrolysis under extreme pH/thermal stress; NDMA impurity monitoring required",
    storageNote: "Maintain below 25 °C; verify supplier API nitrosamine control documentation.",
    defaultEaKjMol: 78,
    defaultT90Days: 1095,
    recommendedTempC: 22,
    atoms: [
      { element: "C", x: -2.4, y: 0.85, z: 0.35, label: "C1 (methyl)" },
      { element: "C", x: -2.4, y: -0.85, z: -0.35, label: "C2 (methyl)" },
      { element: "N", x: -1.45, y: 0.0, z: 0.0, label: "N3 (tertiary)" },
      { element: "C", x: -0.1, y: 0.0, z: 0.0, label: "C4 (biguanide)" },
      { element: "N", x: 0.62, y: 1.12, z: 0.15, label: "N5 (=NH)" },
      { element: "N", x: 0.65, y: -1.12, z: -0.05, label: "N6 (bridge)" },
      { element: "C", x: 2.02, y: -1.05, z: 0.02, label: "C7 (biguanide)" },
      { element: "N", x: 2.65, y: 0.12, z: 0.18, label: "N8 (=NH)" },
      { element: "N", x: 2.72, y: -2.22, z: -0.12, label: "N9 (-NH2)" },
    ],
    bonds: [
      { a: 0, b: 2, order: 1 },
      { a: 1, b: 2, order: 1 },
      { a: 2, b: 3, order: 1 },
      { a: 3, b: 4, order: 2 },
      { a: 3, b: 5, order: 1 },
      { a: 5, b: 6, order: 1 },
      { a: 6, b: 7, order: 2 },
      { a: 6, b: 8, order: 1 },
    ],
  },
  {
    id: "amoxicillin",
    name: "Amoxicillin (Beta-Lactam Core)",
    formula: "C16H19N3O5S",
    molecularWeight: 365.4,
    pubchemCid: 33613,
    degradationPathway: "Strained 4-membered β-lactam ring hydrolysis → inactive penicilloic acid",
    storageNote: "High humidity sensitivity; strict cold-chain/cool-dry storage after reconstitution.",
    defaultEaKjMol: 84,
    defaultT90Days: 540,
    recommendedTempC: 20,
    atoms: [
      { element: "N", x: -0.6, y: 0.0, z: 0.0, label: "N1 (β-lactam)" },
      { element: "C", x: 0.65, y: 0.0, z: 0.45, label: "C2 (β-lactam carbonyl)" },
      { element: "O", x: 1.05, y: -0.3, z: 1.58, label: "O3 (=O)" },
      { element: "C", x: 1.25, y: 1.02, z: -0.45, label: "C4 (CH)" },
      { element: "C", x: -0.15, y: 1.15, z: -0.75, label: "C5 (bridge CH)" },
      { element: "S", x: -0.72, y: 2.35, z: 0.45, label: "S6 (thiazolidine)" },
      { element: "C", x: -2.25, y: 1.65, z: 0.72, label: "C7 (dimethyl)" },
      { element: "C", x: -2.02, y: 0.15, z: 0.45, label: "C8 (CH-COOH)" },
      { element: "C", x: -2.75, y: -0.82, z: 1.38, label: "C9 (carboxyl)" },
      { element: "O", x: -2.4, y: -1.98, z: 1.52, label: "O10 (=O)" },
      { element: "O", x: -3.82, y: -0.35, z: 2.02, label: "O11 (-OH)" },
      { element: "N", x: 2.32, y: 1.82, z: -0.1, label: "N12 (amide)" },
      { element: "C", x: 3.55, y: 1.48, z: -0.58, label: "C13 (carbonyl)" },
      { element: "O", x: 3.78, y: 0.45, z: -1.22, label: "O14 (=O)" },
      { element: "C", x: 4.65, y: 2.48, z: -0.25, label: "C15 (CH-NH2)" },
      { element: "N", x: 4.42, y: 3.75, z: -0.95, label: "N16 (amine)" },
    ],
    bonds: [
      { a: 0, b: 1, order: 1 },
      { a: 1, b: 2, order: 2 },
      { a: 1, b: 3, order: 1 },
      { a: 3, b: 4, order: 1 },
      { a: 4, b: 0, order: 1 },
      { a: 4, b: 5, order: 1 },
      { a: 5, b: 6, order: 1 },
      { a: 6, b: 7, order: 1 },
      { a: 7, b: 0, order: 1 },
      { a: 7, b: 8, order: 1 },
      { a: 8, b: 9, order: 2 },
      { a: 8, b: 10, order: 1 },
      { a: 3, b: 11, order: 1 },
      { a: 11, b: 12, order: 1 },
      { a: 12, b: 13, order: 2 },
      { a: 12, b: 14, order: 1 },
      { a: 14, b: 15, order: 1 },
    ],
  },
];
