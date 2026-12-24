import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import {
  ATOM_RADII,
  CPK_COLORS,
  type AtomData,
  type MoleculeSpec,
} from "../data/molecules";

type RepMode = "ball_stick" | "space_fill" | "wireframe";

interface MoleculeViewer3DProps {
  molecule: MoleculeSpec;
}

function isSoftwareWebGL(): boolean {
  const probe = document.createElement("canvas");
  const gl = probe.getContext("webgl2");
  if (!gl) return true;
  const ext = gl.getExtension("WEBGL_debug_renderer_info");
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export function MoleculeViewer3D({ molecule }: MoleculeViewer3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [repMode, setRepMode] = useState<RepMode>("ball_stick");
  const [selectedAtom, setSelectedAtom] = useState<AtomData | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const builderRef = useRef<((mol: MoleculeSpec, mode: RepMode) => void) | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = isSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglError("WebGL unavailable for 3D molecular rendering.");
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);

    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      38,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(0, 1.8, 10.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = 24;

    const hemi = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 0.95);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff8ee, 1.5);
    key.position.set(8, 10, 8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xbae6fd, 0.7);
    rim.position.set(-8, -4, -6);
    scene.add(rim);

    const molGroup = new THREE.Group();
    scene.add(molGroup);

    const clickables: THREE.Object3D[] = [];
    const disposables: Array<{ dispose: () => void }> = [];

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;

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
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        controls.update();
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    function rebuild(mol: MoleculeSpec, mode: RepMode) {
      clickables.length = 0;
      while (molGroup.children.length > 0) {
        molGroup.remove(molGroup.children[0]);
      }
      for (const d of disposables) d.dispose();
      disposables.length = 0;

      // Center coordinates around geometric centroid
      const cx = mol.atoms.reduce((s, a) => s + a.x, 0) / mol.atoms.length;
      const cy = mol.atoms.reduce((s, a) => s + a.y, 0) / mol.atoms.length;
      const cz = mol.atoms.reduce((s, a) => s + a.z, 0) / mol.atoms.length;

      const sphereGeo = new THREE.SphereGeometry(1, 24, 20);
      const bondCylGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
      disposables.push(sphereGeo, bondCylGeo);

      const bondMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        roughness: 0.42,
        metalness: 0.35,
      });
      disposables.push(bondMat);

      const atomPositions: THREE.Vector3[] = mol.atoms.map(
        (a) => new THREE.Vector3(a.x - cx, a.y - cy, a.z - cz)
      );

      // Atoms
      mol.atoms.forEach((atom, i) => {
        const radiusScale =
          mode === "space_fill" ? 2.1 : mode === "wireframe" ? 0.38 : 1.0;
        const r = ATOM_RADII[atom.element] * radiusScale;
        const mat = new THREE.MeshPhysicalMaterial({
          color: CPK_COLORS[atom.element],
          roughness: atom.element === "C" ? 0.38 : 0.28,
          metalness: 0.08,
          clearcoat: 0.45,
          wireframe: mode === "wireframe",
        });
        disposables.push(mat);

        const mesh = new THREE.Mesh(sphereGeo, mat);
        mesh.position.copy(atomPositions[i]);
        mesh.scale.setScalar(r);
        mesh.userData.atom = atom;
        molGroup.add(mesh);
        clickables.push(mesh);
      });

      // Bonds (hidden in space-filling)
      if (mode !== "space_fill") {
        const up = new THREE.Vector3(0, 1, 0);
        for (const bond of mol.bonds) {
          const pA = atomPositions[bond.a];
          const pB = atomPositions[bond.b];
          const dir = new THREE.Vector3().subVectors(pB, pA);
          const len = dir.length();
          if (len < 0.001) continue;
          const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5);
          const quat = new THREE.Quaternion().setFromUnitVectors(
            up,
            dir.clone().normalize()
          );

          const offsets = bond.order === 2 ? [-0.075, 0.075] : [0];
          const perp = new THREE.Vector3(0, 0, 1);
          if (Math.abs(dir.clone().normalize().dot(perp)) > 0.9) {
            perp.set(1, 0, 0);
          }
          const side = new THREE.Vector3().crossVectors(dir, perp).normalize();

          for (const off of offsets) {
            const cyl = new THREE.Mesh(bondCylGeo, bondMat);
            const r = mode === "wireframe" ? 0.025 : bond.order === 2 ? 0.05 : 0.072;
            cyl.position.copy(mid).addScaledVector(side, off);
            cyl.quaternion.copy(quat);
            cyl.scale.set(r, len, r);
            molGroup.add(cyl);
          }
        }
      }

      controls.target.set(0, 0, 0);
      requestRender();
    }

    builderRef.current = rebuild;
    rebuild(molecule, repMode);

    controls.addEventListener("change", () => requestRender());

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickables, false);
      if (hits.length > 0) {
        setSelectedAtom(hits[0].object.userData.atom as AtomData);
      } else {
        setSelectedAtom(null);
      }
    };

    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      for (const d of disposables) d.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setSelectedAtom(null);
    builderRef.current?.(molecule, repMode);
  }, [molecule, repMode]);

  return (
    <div className="relative w-full h-[360px] rounded-lg border border-slate-200 bg-[#f8fafc] overflow-hidden">
      <div ref={mountRef} className="w-full h-full" />
      {webglError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50 p-4 text-sm text-slate-600">
          {webglError}
        </div>
      )}

      <div className="absolute top-3 left-3 bg-white/95 border border-slate-200 rounded-md px-3 py-1.5 pointer-events-none">
        <p className="text-xs font-semibold text-slate-900">{molecule.name}</p>
        <p className="text-[11px] font-mono text-slate-500">
          {molecule.formula} · MW {molecule.molecularWeight} g/mol · CID {molecule.pubchemCid}
        </p>
      </div>

      <div className="absolute top-3 right-3 hidden sm:flex items-center gap-2 bg-white/95 border border-slate-200 rounded-md px-2.5 py-1 text-[11px] text-slate-600 pointer-events-none">
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#334155]" />C</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#dc2626]" />O</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#2563eb]" />N</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-[#d97706]" />S</span>
      </div>

      {selectedAtom && (
        <div className="absolute bottom-14 left-3 bg-white border border-slate-300 rounded-md px-3 py-1.5 text-xs font-mono text-slate-700 shadow-xs">
          Selected: <strong className="text-slate-900">{selectedAtom.label}</strong> ({selectedAtom.element}) · ({selectedAtom.x.toFixed(2)}, {selectedAtom.y.toFixed(2)}, {selectedAtom.z.toFixed(2)}) Å
        </div>
      )}

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1 bg-white border border-slate-200 p-1 rounded-md shadow-xs">
        {(
          [
            { id: "ball_stick", label: "Ball & Stick" },
            { id: "space_fill", label: "Space-Filling" },
            { id: "wireframe", label: "Wireframe" },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            onClick={() => setRepMode(m.id)}
            className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              repMode === m.id
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}
