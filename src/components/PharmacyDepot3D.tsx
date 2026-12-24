import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  ChevronDown,
  ChevronUp,
  RotateCcw,
  ThermometerSnowflake,
  ShieldAlert,
  Flame,
  LayoutGrid,
} from "lucide-react";
import type { MedicineBatch, StorageZone } from "../types/pharma";
import { evaluateBatchRisk, formatCurrency } from "../lib/pharmaMath";

interface PharmacyDepot3DProps {
  batches: MedicineBatch[];
  selectedBatchId: string | null;
  onSelectBatch: (batchId: string | null) => void;
  simulatedOffsetDays: number;
  onChangeOffsetDays: (days: number) => void;
  focusZoneRequest?: StorageZone | "overview" | null;
  onFocusHandled?: () => void;
}

type CameraPreset = "overview" | "ambient" | "cold_chain" | "quarantine" | "disposal";

const CAMERA_PRESETS: Record<
  CameraPreset,
  { pos: [number, number, number]; target: [number, number, number]; label: string }
> = {
  overview: { pos: [16, 12.5, 17.5], target: [0, 1.3, 0], label: "Overview" },
  ambient: { pos: [-7.5, 6.2, 9.5], target: [-4.2, 1.8, -1.8], label: "Ambient" },
  cold_chain: { pos: [8.8, 5.2, 9.8], target: [4.8, 1.7, -1.8], label: "Cold-Chain" },
  quarantine: { pos: [-7.8, 4.6, 10.6], target: [-4.6, 0.9, 4.3], label: "Quarantine" },
  disposal: { pos: [9.0, 4.8, 10.8], target: [5.0, 0.9, 4.3], label: "Disposal" },
};

const RISK_HEX = {
  SAFE: 0x0f766e,
  WATCH: 0x0284c7,
  HIGH: 0xd97706,
  CRITICAL: 0xea580c,
  EXPIRED: 0xbe123c,
};

function isSoftwareWebGL(): boolean {
  const probeCanvas = document.createElement("canvas");
  const gl = probeCanvas.getContext("webgl2");
  if (!gl) return true;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function createFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#e8edf2";
  ctx.fillRect(0, 0, 512, 512);

  // Subtle epoxy concrete grain
  ctx.fillStyle = "rgba(15, 23, 42, 0.02)";
  for (let i = 0; i < 1600; i++) {
    const x = (i * 73) % 512;
    const y = (i * 197) % 512;
    ctx.fillRect(x, y, 2, 2);
  }

  // Fine tile seams
  ctx.strokeStyle = "#cfd8e3";
  ctx.lineWidth = 2;
  for (let i = 0; i <= 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(8, 8);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createZoneSignTexture(title: string, subtitle: string, accentHex: string, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, 18, 128);
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 40px sans-serif";
  ctx.fillText(title, 36, 58);
  ctx.fillStyle = "#94a3b8";
  ctx.font = "24px monospace";
  ctx.fillText(subtitle, 36, 98);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createCartonLabelTexture(
  drugShort: string,
  batchNo: string,
  bandColorHex: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(0, 0, 256, 192);
  ctx.fillStyle = bandColorHex;
  ctx.fillRect(0, 0, 256, 46);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(drugShort.slice(0, 18), 14, 30);
  ctx.fillStyle = "#1e293b";
  ctx.font = "bold 18px monospace";
  ctx.fillText(batchNo.slice(0, 14), 14, 86);
  // Crisp faux barcode
  ctx.fillStyle = "#0f172a";
  let bx = 14;
  for (let i = 0; i < 24; i++) {
    const w = ((batchNo.charCodeAt(i % batchNo.length) + i) % 3) * 2 + 2;
    ctx.fillRect(bx, 114, w, 44);
    bx += w + 3;
    if (bx > 236) break;
  }
  ctx.fillStyle = "#64748b";
  ctx.font = "13px sans-serif";
  ctx.fillText("FEFO GMP", 14, 178);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createRackGroup(
  width: number,
  height: number,
  depth: number,
  shelves: number,
  uprightMat: THREE.Material,
  beamMat: THREE.Material,
  deckMat: THREE.Material,
  bollardMat: THREE.Material
): THREE.Group {
  const group = new THREE.Group();
  const postRadius = 0.065;
  const postGeo = new THREE.BoxGeometry(postRadius * 2, height, postRadius * 2);
  const footGeo = new THREE.BoxGeometry(0.24, 0.05, 0.24);
  const xs = [-width / 2, width / 2];
  const zs = [-depth / 2, depth / 2];

  // 4 steel uprights + baseplates
  for (const x of xs) {
    for (const z of zs) {
      const post = new THREE.Mesh(postGeo, uprightMat);
      post.position.set(x, height / 2, z);
      post.castShadow = true;
      post.receiveShadow = true;
      group.add(post);

      const foot = new THREE.Mesh(footGeo, uprightMat);
      foot.position.set(x, 0.025, z);
      group.add(foot);
    }
  }

  // Side bracing bars
  const sideBraceGeo = new THREE.BoxGeometry(0.045, 0.045, depth);
  const shelfDeckGeo = new THREE.BoxGeometry(width - 0.14, 0.045, depth - 0.12);
  const frontBeamGeo = new THREE.BoxGeometry(width, 0.11, 0.07);

  for (let s = 0; s < shelves; s++) {
    const y = 0.28 + s * ((height - 0.95) / Math.max(1, shelves - 1));
    // Front & back orange/teal industrial beams
    for (const z of zs) {
      const beam = new THREE.Mesh(frontBeamGeo, beamMat);
      beam.position.set(0, y, z);
      beam.castShadow = true;
      group.add(beam);
    }
    // Side ties
    for (const x of xs) {
      const tie = new THREE.Mesh(sideBraceGeo, uprightMat);
      tie.position.set(x, y, 0);
      group.add(tie);
    }
    // Wire deck shelf
    const deck = new THREE.Mesh(shelfDeckGeo, deckMat);
    deck.position.set(0, y + 0.045, 0);
    deck.receiveShadow = true;
    group.add(deck);
  }

  // Safety corner bollards
  const bollardGeo = new THREE.CylinderGeometry(0.07, 0.07, 0.58, 12);
  const capGeo = new THREE.SphereGeometry(0.07, 10, 8);
  for (const x of [-width / 2 - 0.26, width / 2 + 0.26]) {
    const bollard = new THREE.Mesh(bollardGeo, bollardMat);
    bollard.position.set(x, 0.29, depth / 2 + 0.22);
    bollard.castShadow = true;
    group.add(bollard);
    const cap = new THREE.Mesh(capGeo, bollardMat);
    cap.position.set(x, 0.58, depth / 2 + 0.22);
    group.add(cap);
  }

  return group;
}

function createWasteDrumGroup(colorHex: number, rimMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.42,
    metalness: 0.12,
  });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.94, 20), bodyMat);
  body.position.y = 0.47;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Structural ribs
  for (const ry of [0.22, 0.68]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.022, 8, 24), bodyMat);
    rib.rotation.x = Math.PI / 2;
    rib.position.y = ry;
    g.add(rib);
  }

  // Clamped metallic lid ring
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.07, 20), rimMat);
  lid.position.y = 0.955;
  lid.castShadow = true;
  g.add(lid);

  const plug = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), rimMat);
  plug.position.set(0.16, 1.0, 0.08);
  g.add(plug);

  return g;
}

function createPalletJackGroup(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.38, metalness: 0.4 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.2 });

  // Dual forks
  for (const x of [-0.26, 0.26]) {
    const fork = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.07, 1.4), steelMat);
    fork.position.set(x, 0.09, 0.2);
    fork.castShadow = true;
    g.add(fork);

    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), darkMat);
    roller.rotation.z = Math.PI / 2;
    roller.position.set(x, 0.055, 0.78);
    g.add(roller);
  }

  // Rear hydraulic mast + pump housing
  const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.32, 0.22), steelMat);
  yoke.position.set(0, 0.24, -0.45);
  yoke.castShadow = true;
  g.add(yoke);

  const pump = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.56, 14), darkMat);
  pump.position.set(0, 0.35, -0.58);
  g.add(pump);

  // Steering wheels
  for (const x of [-0.14, 0.14]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.07, 14), darkMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(x, 0.11, -0.58);
    g.add(wheel);
  }

  // Tiller handle
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.05, 10), darkMat);
  arm.position.set(0, 0.88, -0.78);
  arm.rotation.x = 0.28;
  g.add(arm);

  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.055, 0.06), steelMat);
  grip.position.set(0, 1.36, -0.92);
  g.add(grip);

  return g;
}

export function PharmacyDepot3D({
  batches,
  selectedBatchId,
  onSelectBatch,
  simulatedOffsetDays,
  onChangeOffsetDays,
  focusZoneRequest,
  onFocusHandled,
}: PharmacyDepot3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [activePreset, setActivePreset] = useState<CameraPreset>("overview");
  const [dockOpen, setDockOpen] = useState(true);
  const [thermalMode, setThermalMode] = useState(false);
  const [webglError, setWebglError] = useState<string | null>(null);

  const onSelectRef = useRef(onSelectBatch);
  onSelectRef.current = onSelectBatch;

  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });

  const sceneControllerRef = useRef<{
    applyPreset: (preset: CameraPreset) => void;
    updateBatches: (nextBatches: MedicineBatch[], selId: string | null, offset: number, thermal: boolean) => void;
  } | null>(null);

  const selectedBatch = batches.find((b) => b.id === selectedBatchId) ?? null;
  const selectedMetrics = selectedBatch ? evaluateBatchRisk(selectedBatch, simulatedOffsetDays) : null;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    const isSoftwareGl = isSoftwareWebGL();
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglError("WebGL is unavailable in this browser environment. Use the Inventory table below to inspect all batches.");
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError("3D graphics context was lost. Refresh or switch views to restore.");
    };
    const onContextRestored = () => {
      setWebglError(null);
      requestRender();
    };
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeef2f6);
    scene.fog = new THREE.Fog(0xeef2f6, 26, 62);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      120
    );
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 5;
    controls.maxDistance = 36;
    controls.update();

    // Lighting rig: warm key, cool sky/ground hemi, soft back rim
    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x94a3b8, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.45);
    keyLight.position.set(14, 18, 12);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xcce7ff, 0.65);
    rimLight.position.set(-14, 9, -12);
    scene.add(rimLight);

    // Floor slab + subtle grid texture
    const floorTex = createFloorTexture(maxAniso);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.82,
      metalness: 0.04,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Zone floor markings (offset Y + polygonOffset to avoid Z-fighting)
    const addZonePad = (x: number, z: number, w: number, d: number, fillHex: number, borderHex: number) => {
      const padMat = new THREE.MeshStandardMaterial({
        color: fillHex,
        roughness: 0.88,
        metalness: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(w, d), padMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(x, 0.015, z);
      pad.receiveShadow = true;
      scene.add(pad);

      const borderGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d));
      const border = new THREE.LineSegments(
        borderGeo,
        new THREE.LineBasicMaterial({ color: borderHex })
      );
      border.rotation.x = -Math.PI / 2;
      border.position.set(x, 0.025, z);
      scene.add(border);
    };

    addZonePad(-4.2, -2.0, 9.2, 5.2, 0xe2e8f0, 0x0f766e);
    addZonePad(4.8, -2.0, 7.2, 5.2, 0xdbeafe, 0x0284c7);
    addZonePad(-4.6, 4.3, 8.2, 4.6, 0xfef3c7, 0xd97706);
    addZonePad(5.0, 4.3, 7.0, 4.6, 0xffe4e6, 0xbe123c);

    // Rear cleanroom architectural wall backdrop
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.9, metalness: 0.02 });
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(26, 7.2, 0.28), wallMat);
    backWall.position.set(0, 3.6, -6.2);
    backWall.receiveShadow = true;
    scene.add(backWall);

    // Shared materials
    const uprightMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 });
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.48, metalness: 0.25 });
    const coldBeamMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.35 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.62, metalness: 0.55 });
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.42, metalness: 0.1 });
    const aluMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.28, metalness: 0.85 });

    // 1. Ambient GMP Racks A & B
    const rackA = createRackGroup(3.6, 4.2, 1.55, 3, uprightMat, beamMat, deckMat, bollardMat);
    rackA.position.set(-6.4, 0, -2.0);
    scene.add(rackA);

    const rackB = createRackGroup(3.6, 4.2, 1.55, 3, uprightMat, beamMat, deckMat, bollardMat);
    rackB.position.set(-2.0, 0, -2.0);
    scene.add(rackB);

    // 2. Cold-Chain Glass Vault (2-8 C)
    const vaultGroup = new THREE.Group();
    vaultGroup.position.set(4.8, 0, -2.0);
    const vW = 6.2;
    const vH = 4.6;
    const vD = 4.0;

    // Aluminum structural corner mullions + roof frame
    const colGeo = new THREE.BoxGeometry(0.14, vH, 0.14);
    for (const sx of [-vW / 2, vW / 2]) {
      for (const sz of [-vD / 2, vD / 2]) {
        const col = new THREE.Mesh(colGeo, aluMat);
        col.position.set(sx, vH / 2, sz);
        col.castShadow = true;
        vaultGroup.add(col);
      }
    }
    const roofPlate = new THREE.Mesh(
      new THREE.BoxGeometry(vW + 0.18, 0.18, vD + 0.18),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5, metalness: 0.3 })
    );
    roofPlate.position.set(0, vH + 0.06, 0);
    roofPlate.castShadow = true;
    vaultGroup.add(roofPlate);

    // Ceiling evaporator HVAC cooling unit (composite)
    const evapBody = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.55, 0.72),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.2 })
    );
    evapBody.position.set(0, vH - 0.36, -vD / 2 + 0.6);
    vaultGroup.add(evapBody);
    for (const fx of [-0.6, 0.6]) {
      const fanRing = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 16), aluMat);
      fanRing.rotation.x = Math.PI / 2;
      fanRing.position.set(fx, vH - 0.36, -vD / 2 + 0.97);
      vaultGroup.add(fanRing);
    }

    // Internal stainless rack
    const coldRack = createRackGroup(4.6, 3.8, 1.4, 3, aluMat, coldBeamMat, deckMat, bollardMat);
    coldRack.position.set(0, 0, -0.45);
    vaultGroup.add(coldRack);

    // Transparent frosted glass panes (depthWrite: false + renderOrder for crisp interior)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      roughness: 0.12,
      metalness: 0.05,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(vW, vH), glassMat);
    frontGlass.position.set(0, vH / 2, vD / 2);
    frontGlass.renderOrder = 2;
    vaultGroup.add(frontGlass);
    const leftGlass = new THREE.Mesh(new THREE.PlaneGeometry(vD, vH), glassMat);
    leftGlass.rotation.y = Math.PI / 2;
    leftGlass.position.set(-vW / 2, vH / 2, 0);
    leftGlass.renderOrder = 2;
    vaultGroup.add(leftGlass);
    const rightGlass = new THREE.Mesh(new THREE.PlaneGeometry(vD, vH), glassMat);
    rightGlass.rotation.y = Math.PI / 2;
    rightGlass.position.set(vW / 2, vH / 2, 0);
    rightGlass.renderOrder = 2;
    vaultGroup.add(rightGlass);

    scene.add(vaultGroup);

    // 3. Quarantine & Returns Staging Cage
    const qGroup = new THREE.Group();
    qGroup.position.set(-4.6, 0, 4.3);
    const qPallet = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.16, 2.2),
      new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.78, metalness: 0.05 })
    );
    qPallet.position.set(0, 0.08, 0);
    qPallet.receiveShadow = true;
    qPallet.castShadow = true;
    qGroup.add(qPallet);

    // Low perimeter guard rail (open front for visibility)
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4, metalness: 0.35 });
    for (const px of [-2.4, 2.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.35, 0.08), railMat);
      post.position.set(px, 0.675, -1.25);
      qGroup.add(post);
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 2.5), railMat);
      sideRail.position.set(px, 0.9, 0);
      qGroup.add(sideRail);
    }
    const rearRailTop = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.06, 0.06), railMat);
    rearRailTop.position.set(0, 1.25, -1.25);
    qGroup.add(rearRailTop);
    const rearRailMid = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.06, 0.06), railMat);
    rearRailMid.position.set(0, 0.68, -1.25);
    qGroup.add(rearRailMid);

    // Hand pallet jack staged beside Quarantine
    const palletJack = createPalletJackGroup();
    palletJack.position.set(-3.15, 0, 0.25);
    palletJack.rotation.y = 0.28;
    qGroup.add(palletJack);
    scene.add(qGroup);

    // 4. Authorized Disposal & Incineration Staging Bay
    const dGroup = new THREE.Group();
    dGroup.position.set(5.0, 0, 4.3);
    const spillPallet = new THREE.Mesh(
      new THREE.BoxGeometry(4.8, 0.18, 2.4),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, metalness: 0.35 })
    );
    spillPallet.position.set(0, 0.09, 0);
    spillPallet.receiveShadow = true;
    spillPallet.castShadow = true;
    dGroup.add(spillPallet);

    // Segregated biomedical waste drums (composite)
    const yellowDrum1 = createWasteDrumGroup(0xeab308, uprightMat);
    yellowDrum1.position.set(-1.55, 0.18, -0.55);
    dGroup.add(yellowDrum1);
    const yellowDrum2 = createWasteDrumGroup(0xeab308, uprightMat);
    yellowDrum2.position.set(-0.65, 0.18, -0.55);
    dGroup.add(yellowDrum2);
    const redDrum = createWasteDrumGroup(0xdc2626, uprightMat);
    redDrum.position.set(1.55, 0.18, -0.55);
    dGroup.add(redDrum);
    const blueDrum = createWasteDrumGroup(0x2563eb, uprightMat);
    blueDrum.position.set(1.55, 0.18, 0.45);
    dGroup.add(blueDrum);
    scene.add(dGroup);

    // Zone overhead sign panels (mounted to back wall / freestanding)
    const addSign = (x: number, y: number, z: number, w: number, h: number, title: string, sub: string, accent: string) => {
      const tex = createZoneSignTexture(title, sub, accent, maxAniso);
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, 0.08),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, metalness: 0.1 })
      );
      sign.position.set(x, y, z);
      scene.add(sign);
    };

    addSign(-4.2, 5.45, -5.98, 4.4, 1.08, "AMBIENT GMP STORAGE", "15–25 °C · RACKS A & B", "#0f766e");
    addSign(4.8, 5.45, -5.98, 4.4, 1.08, "COLD-CHAIN VAULT", "2–8 °C · BIOLOGICS", "#0284c7");

    // Floor plinth signs for front bays
    const addLowSign = (x: number, z: number, title: string, sub: string, accent: string) => {
      const g = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.15, 0.08), uprightMat);
      post.position.set(0, 0.575, 0);
      g.add(post);
      const tex = createZoneSignTexture(title, sub, accent, maxAniso);
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(2.3, 0.56, 0.06),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })
      );
      board.position.set(0, 1.28, 0);
      g.add(board);
      g.position.set(x, 0, z);
      scene.add(g);
    };
    addLowSign(-2.4, 6.2, "QUARANTINE & RETURNS", "RMA HOLD BAY", "#d97706");
    addLowSign(2.8, 6.2, "AUTHORIZED DISPOSAL", "INCINERATION STAGING", "#be123c");

    // Dynamic batch cartons group
    const batchGroup = new THREE.Group();
    scene.add(batchGroup);

    const clickableMeshes: THREE.Object3D[] = [];
    const disposableBatchResources: Array<{ dispose: () => void }> = [];

    function clearBatchMeshes() {
      clickableMeshes.length = 0;
      while (batchGroup.children.length > 0) {
        batchGroup.remove(batchGroup.children[0]);
      }
      for (const r of disposableBatchResources) {
        r.dispose();
      }
      disposableBatchResources.length = 0;
    }

    function getBatchWorldPosition(batch: MedicineBatch, indexInZone: number): [number, number, number] {
      const shelfY = (shelfIdx: number) => 0.34 + shelfIdx * ((4.2 - 0.95) / 2);
      const coldShelfY = (shelfIdx: number) => 0.34 + shelfIdx * ((3.8 - 0.95) / 2);
      if (batch.storageZone === "ambient_a") {
        const s = Math.min(2, indexInZone % 3);
        const col = Math.floor(indexInZone / 3);
        return [-7.2 + col * 1.45, shelfY(s) + 0.38, -2.0];
      }
      if (batch.storageZone === "ambient_b") {
        const s = Math.min(2, indexInZone % 3);
        const col = Math.floor(indexInZone / 3);
        return [-2.8 + col * 1.45, shelfY(s) + 0.38, -2.0];
      }
      if (batch.storageZone === "cold_chain") {
        const s = Math.min(2, indexInZone % 3);
        const col = Math.floor(indexInZone / 3);
        return [3.8 + col * 1.85, coldShelfY(s) + 0.38, -2.45];
      }
      if (batch.storageZone === "quarantine") {
        const col = indexInZone % 3;
        const row = Math.floor(indexInZone / 3);
        return [-5.8 + col * 1.28, 0.56 + row * 0.72, 4.35];
      }
      // disposal
      const col = indexInZone % 2;
      const row = Math.floor(indexInZone / 2);
      return [4.75 + col * 0.98, 0.56 + row * 0.68, 4.65];
    }

    function rebuildBatches(
      nextBatches: MedicineBatch[],
      selId: string | null,
      offset: number,
      thermal: boolean
    ) {
      clearBatchMeshes();
      const zoneCounts: Record<StorageZone, number> = {
        ambient_a: 0,
        ambient_b: 0,
        cold_chain: 0,
        quarantine: 0,
        disposal: 0,
      };

      const boxGeo = new THREE.BoxGeometry(0.95, 0.68, 0.78);
      const tapeGeo = new THREE.BoxGeometry(0.97, 0.04, 0.16);
      const ringGeo = new THREE.BoxGeometry(1.06, 0.76, 0.88);
      disposableBatchResources.push(boxGeo, tapeGeo, ringGeo);

      for (const batch of nextBatches) {
        if (batch.status === "disposed" || batch.status === "returned") continue;
        const idx = zoneCounts[batch.storageZone];
        zoneCounts[batch.storageZone] += 1;

        const [x, y, z] = getBatchWorldPosition(batch, idx);
        const risk = evaluateBatchRisk(batch, offset);

        let colorHex = RISK_HEX[risk.riskTier];
        if (thermal) {
          // Thermal excursion view highlights actual observed max temp delta
          const delta = Math.max(0, batch.maxObservedTempC - batch.recommendedTempC);
          if (delta >= 6) colorHex = 0xbe123c;
          else if (delta >= 3) colorHex = 0xea580c;
          else if (delta >= 1.5) colorHex = 0xd97706;
          else colorHex = 0x0284c7;
        }

        const labelTex = createCartonLabelTexture(
          batch.drugName,
          batch.batchNumber,
          `#${colorHex.toString(16).padStart(6, "0")}`,
          maxAniso
        );
        disposableBatchResources.push(labelTex);

        const bodyMat = new THREE.MeshStandardMaterial({
          color: colorHex,
          roughness: 0.56,
          metalness: 0.05,
        });
        const labelMat = new THREE.MeshStandardMaterial({
          map: labelTex,
          roughness: 0.62,
          metalness: 0.02,
        });
        const tapeMat = new THREE.MeshStandardMaterial({
          color: 0xe2e8f0,
          roughness: 0.4,
          metalness: 0.08,
        });
        disposableBatchResources.push(bodyMat, labelMat, tapeMat);

        const cartonGroup = new THREE.Group();
        cartonGroup.position.set(x, y, z);

        const boxMaterials = [bodyMat, bodyMat, bodyMat, bodyMat, labelMat, labelMat];
        const mesh = new THREE.Mesh(boxGeo, boxMaterials);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData.batchId = batch.id;
        cartonGroup.add(mesh);
        clickableMeshes.push(mesh);

        const tape = new THREE.Mesh(tapeGeo, tapeMat);
        tape.position.set(0, 0.34, 0);
        cartonGroup.add(tape);

        if (batch.id === selId) {
          const edges = new THREE.EdgesGeometry(ringGeo);
          const outlineMat = new THREE.LineBasicMaterial({ color: 0x0f172a });
          const outline = new THREE.LineSegments(edges, outlineMat);
          cartonGroup.add(outline);
          disposableBatchResources.push(edges, outlineMat);
        }

        batchGroup.add(cartonGroup);
      }

      requestRender();
    }

    // Coalesced on-demand renderer + smooth camera damping
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        renderDirty = false;
        const dt = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        let needsMore = false;
        if (cameraGoalRef.current.active) {
          const lambda = 7.5;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, lambda, dt);
          controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, lambda, dt);
          controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, lambda, dt);
          controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, lambda, dt);

          const distPos = camera.position.distanceTo(cameraGoalRef.current.pos);
          const distTgt = controls.target.distanceTo(cameraGoalRef.current.target);
          if (distPos < 0.04 && distTgt < 0.04) {
            cameraGoalRef.current.active = false;
          } else {
            needsMore = true;
          }
        }

        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || needsMore) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    controls.addEventListener("start", () => {
      cameraGoalRef.current.active = false;
    });
    controls.addEventListener("change", () => requestRender());

    // Raycasting selection (click + throttled hover cursor)
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHover = 0;

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHover < 60) return;
      lastHover = now;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      renderer.domElement.style.cursor = hits.length > 0 ? "pointer" : "grab";
    };

    const handlePointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (moved > 5) return; // Ignore orbit drag
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableMeshes, false);
      if (hits.length > 0) {
        const bId = hits[0].object.userData.batchId as string | undefined;
        if (bId) onSelectRef.current(bId);
      }
    };

    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    const ro = new ResizeObserver(handleResize);
    ro.observe(container);

    sceneControllerRef.current = {
      applyPreset: (preset: CameraPreset) => {
        const cfg = CAMERA_PRESETS[preset];
        cameraGoalRef.current.pos.set(...cfg.pos);
        cameraGoalRef.current.target.set(...cfg.target);
        cameraGoalRef.current.active = true;
        requestRender();
      },
      updateBatches: rebuildBatches,
    };

    rebuildBatches(batches, selectedBatchId, simulatedOffsetDays, thermalMode);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      clearBatchMeshes();
      floorTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // Mount once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update batch cartons reactively without tearing down WebGL context
  useEffect(() => {
    sceneControllerRef.current?.updateBatches(batches, selectedBatchId, simulatedOffsetDays, thermalMode);
  }, [batches, selectedBatchId, simulatedOffsetDays, thermalMode]);

  useEffect(() => {
    if (!focusZoneRequest) return;
    const mapped: CameraPreset =
      focusZoneRequest === "ambient_a" || focusZoneRequest === "ambient_b"
        ? "ambient"
        : focusZoneRequest === "cold_chain"
        ? "cold_chain"
        : focusZoneRequest === "quarantine"
        ? "quarantine"
        : focusZoneRequest === "disposal"
        ? "disposal"
        : "overview";
    setActivePreset(mapped);
    sceneControllerRef.current?.applyPreset(mapped);
    onFocusHandled?.();
  }, [focusZoneRequest, onFocusHandled]);

  const handlePreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    sceneControllerRef.current?.applyPreset(preset);
  };

  return (
    <div className="relative w-full h-[500px] lg:h-[540px] rounded-lg border border-slate-200 bg-[#eef2f6] overflow-hidden select-none">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="w-full h-full" />

      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 p-6 text-center z-20">
          <p className="max-w-md text-sm text-slate-700">{webglError}</p>
        </div>
      )}

      {/* Subtle top-left title & legend (compact, non-occluding) */}
      <div className="absolute top-3.5 left-4 z-10 pointer-events-none">
        <div className="bg-white/95 border border-slate-200 rounded-md px-3 py-2 shadow-xs">
          <p className="text-xs font-semibold text-slate-900 tracking-tight">
            GMP Depot Digital Twin
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            {thermalMode ? "Overlay: Thermal Excursion ΔT" : `Horizon: +${simulatedOffsetDays} days`}
            {" · "}Click any carton to inspect
          </p>
        </div>
      </div>

      {/* Compact legend at top-right */}
      <div className="hidden sm:flex items-center gap-3 absolute top-3.5 right-4 z-10 bg-white/95 border border-slate-200 rounded-md px-3 py-1.5 text-[11px] text-slate-600 pointer-events-none">
        {thermalMode ? (
          <>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#0284c7]" />Nominal</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#d97706]" />+1.5 °C</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#ea580c]" />+3 °C</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#be123c]" />≥6 °C</span>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#0f766e]" />Safe</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#0284c7]" />Watch</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#d97706]" />High</span>
            <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-xs bg-[#be123c]" />Expired</span>
          </>
        )}
      </div>

      {/* Selected Carton Readout pinned bottom-left ONLY when user selects a carton */}
      {selectedBatch && selectedMetrics && dockOpen && (
        <div className="absolute bottom-[78px] left-1/2 -translate-x-1/2 w-[min(92vw,720px)] z-10 bg-white border border-slate-300 rounded-md px-4 py-2.5 shadow-sm flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-semibold text-slate-900">{selectedBatch.batchNumber}</span>
              <span>·</span>
              <span className="truncate font-medium text-slate-800">{selectedBatch.drugName}</span>
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] font-mono tabular-nums text-slate-600">
              <span>{selectedMetrics.daysToExpiry <= 0 ? `EXPIRED ${Math.abs(selectedMetrics.daysToExpiry)}d` : `${selectedMetrics.daysToExpiry}d left`}</span>
              <span>·</span>
              <span>Arrhenius Δ: -{selectedMetrics.excursionDaysLost}d</span>
              <span>·</span>
              <span>Risk: {selectedMetrics.riskScore}/100 ({selectedMetrics.riskTier})</span>
              <span>·</span>
              <span>At Risk: {formatCurrency(selectedMetrics.valueAtRiskUsd)}</span>
            </div>
          </div>
          <button
            onClick={() => onSelectBatch(null)}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 px-2 py-1 rounded border border-slate-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-col items-center max-w-[95vw]">
        <button
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1 flex items-center gap-1 bg-white/95 border border-slate-200 border-b-0 rounded-t-md px-3 py-0.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
        >
          {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          {dockOpen ? "Hide Controls" : "Show Controls"}
        </button>

        {dockOpen && (
          <div className="bg-white border border-slate-200 rounded-md px-3 py-2 shadow-sm flex flex-wrap items-center justify-center gap-2.5 sm:gap-3.5">
            {/* Camera presets */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md">
              {(
                [
                  { id: "overview", icon: LayoutGrid, label: "Overview" },
                  { id: "ambient", icon: RotateCcw, label: "Ambient" },
                  { id: "cold_chain", icon: ThermometerSnowflake, label: "Cold-Chain" },
                  { id: "quarantine", icon: ShieldAlert, label: "Quarantine" },
                  { id: "disposal", icon: Flame, label: "Disposal" },
                ] as const
              ).map(({ id, icon: Icon, label }) => (
                <button
                  key={id}
                  onClick={() => handlePreset(id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activePreset === id
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="hidden md:block h-5 w-px bg-slate-200" />

            {/* Time scrubber */}
            <label className="flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap shrink-0">
              <span className="font-medium text-slate-700">Forecast</span>
              <input
                type="range"
                min={0}
                max={180}
                step={5}
                value={simulatedOffsetDays}
                onChange={(e) => onChangeOffsetDays(Number(e.target.value))}
                className="sci-slider w-24 sm:w-28"
                aria-label="Simulate days forward"
              />
              <span className="font-mono tabular-nums w-11 text-right font-semibold text-slate-900">
                +{simulatedOffsetDays}d
              </span>
            </label>

            <div className="hidden md:block h-5 w-px bg-slate-200" />

            {/* Thermal overlay toggle */}
            <button
              onClick={() => setThermalMode((v) => !v)}
              className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                thermalMode
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-700 border-slate-300 hover:border-slate-400"
              }`}
            >
              {thermalMode ? "Thermal View On" : "Thermal Risk"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
