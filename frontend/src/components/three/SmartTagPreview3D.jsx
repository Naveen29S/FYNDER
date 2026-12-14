/* eslint-disable react/no-unknown-property */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import {
  ThreeCanvasBoundary,
  attachWebGLContextHandlers,
  detectWebGLSupport,
  usePageVisible
} from "./ThreeCanvasBoundary.jsx";

function fnv1aHash(str) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function isFinderCell(r, c, size) {
  const inTopLeft = r < 7 && c < 7;
  const inTopRight = r < 7 && c >= size - 7;
  const inBottomLeft = r >= size - 7 && c < 7;
  if (!inTopLeft && !inTopRight && !inBottomLeft) return null;
  const lr = r >= size - 7 ? r - (size - 7) : r;
  const lc = c >= size - 7 ? c - (size - 7) : c;
  if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
  if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
  return false;
}

function createQrCanvasTexture(value = "FYNDER-TAG") {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const size = 256;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#F4F7F6";
  ctx.fillRect(0, 0, size, size);

  const modules = 21;
  const margin = 20;
  const cell = (size - margin * 2) / modules;
  let state = fnv1aHash(String(value || "FYNDER-TAG"));

  ctx.fillStyle = "#050E0C";
  for (let r = 0; r < modules; r += 1) {
    for (let c = 0; c < modules; c += 1) {
      const finder = isFinderCell(r, c, modules);
      let filled = false;
      if (finder !== null) {
        filled = finder;
      } else if (
        (r === 7 && (c < 8 || c >= modules - 8)) ||
        (c === 7 && (r < 8 || r >= modules - 8))
      ) {
        filled = false;
      } else if (r === 6 || c === 6) {
        filled = (r + c) % 2 === 0;
      } else {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        filled = ((state >>> 24) & 1) === 1;
      }
      if (filled) {
        ctx.fillRect(margin + c * cell, margin + r * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const PRESET_SPECS = {
  keychain: {
    args: [1.55, 2.05, 0.14],
    radius: 0.16,
    qrSize: [1.05, 1.05],
    qrPos: [0, -0.1, 0.075],
    bodyColor: "#0A221C",
    trimColor: "#E2B45C",
    hasRing: true,
    ringPos: [0, 1.18, 0]
  },
  luggage: {
    args: [1.85, 2.65, 0.12],
    radius: 0.14,
    qrSize: [1.22, 1.22],
    qrPos: [0, -0.18, 0.066],
    bodyColor: "#091916",
    trimColor: "#10B981",
    hasRing: true,
    ringPos: [0, 1.46, 0]
  },
  sticker: {
    args: [1.75, 1.75, 0.04],
    radius: 0.22,
    qrSize: [1.24, 1.24],
    qrPos: [0, 0, 0.025],
    bodyColor: "#0E2620",
    trimColor: "#E2B45C",
    hasRing: false,
    ringPos: [0, 0, 0]
  }
};

function SmartTagMesh({ qrValue, stylePreset = "keychain", paused = false }) {
  const groupRef = useRef(null);
  const spec = PRESET_SPECS[stylePreset] || PRESET_SPECS.keychain;

  const qrTexture = useMemo(() => createQrCanvasTexture(qrValue), [qrValue]);

  useEffect(() => {
    return () => {
      if (qrTexture) qrTexture.dispose();
    };
  }, [qrTexture]);

  useFrame((state) => {
    if (paused || !groupRef.current) return;
    const t = state.clock.getElapsedTime();
    groupRef.current.position.y = Math.sin(t * 1.1) * 0.06;
  });

  return (
    <group ref={groupRef}>
      {/* Main rounded tag body */}
      <RoundedBox args={spec.args} radius={spec.radius} smoothness={4}>
        <meshStandardMaterial
          color={spec.bodyColor}
          metalness={0.62}
          roughness={0.32}
        />
      </RoundedBox>

      {/* Subtle gold/emerald bezel backing */}
      <RoundedBox
        args={[spec.args[0] + 0.05, spec.args[1] + 0.05, Math.max(0.02, spec.args[2] * 0.35)]}
        radius={spec.radius}
        smoothness={3}
        position={[0, 0, -spec.args[2] * 0.15]}
      >
        <meshStandardMaterial
          color={spec.trimColor}
          metalness={0.85}
          roughness={0.22}
        />
      </RoundedBox>

      {/* Live QR canvas texture plane */}
      {qrTexture && (
        <mesh position={spec.qrPos}>
          <planeGeometry args={spec.qrSize} />
          <meshStandardMaterial map={qrTexture} roughness={0.45} metalness={0.05} />
        </mesh>
      )}

      {/* Hardware ring for keychain / luggage */}
      {spec.hasRing && (
        <mesh position={spec.ringPos} rotation={[0, 0, 0]}>
          <torusGeometry args={[0.24, 0.04, 16, 40]} />
          <meshStandardMaterial
            color="#E2B45C"
            metalness={0.92}
            roughness={0.18}
          />
        </mesh>
      )}
    </group>
  );
}

function SmartTagFallback({ qrValue, stylePreset = "keychain", className = "" }) {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 rounded-2xl border border-[var(--border-gold)] bg-[#091916] p-4 ${className}`}
      role="img"
      aria-label={`FYNDER ${stylePreset} Smart Tag preview`}
    >
      <div className="rounded-xl border border-[#E2B45C]/40 bg-[#F4F7F6] px-4 py-3 text-center font-mono text-[10px] font-semibold tracking-wider text-[#050E0C]">
        {qrValue || "FYNDER-TAG"}
      </div>
      <span className="font-mono text-[10px] uppercase tracking-widest text-[#E2B45C]">
        {stylePreset} Tag
      </span>
    </div>
  );
}

export function SmartTagPreview3D({
  qrValue = "FYNDER-TAG-01",
  stylePreset = "keychain",
  lowPowerMode = false,
  className = "h-64 w-full",
  fallback
}) {
  const pageVisible = usePageVisible();
  const [webglOk] = useState(() => detectWebGLSupport());
  const [contextLost, setContextLost] = useState(false);

  if (!webglOk || lowPowerMode || contextLost) {
    return fallback || <SmartTagFallback qrValue={qrValue} stylePreset={stylePreset} className={className} />;
  }

  return (
    <ThreeCanvasBoundary
      fallback={fallback || <SmartTagFallback qrValue={qrValue} stylePreset={stylePreset} className={className} />}
      className={className}
    >
      <div className={className}>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 0.25, 4.4], fov: 38 }}
          frameloop={pageVisible ? "always" : "demand"}
          gl={{ antialias: true, alpha: true }}
          onCreated={({ gl }) => {
            attachWebGLContextHandlers(
              gl.domElement,
              () => setContextLost(true),
              () => setContextLost(false)
            );
          }}
        >
          <ambientLight intensity={0.62} color="#ecfaf4" />
          <directionalLight position={[4, 5, 5]} intensity={1.7} color="#fff5de" />
          <pointLight position={[-3, -2, 3]} intensity={1.1} color="#10B981" distance={9} />
          <SmartTagMesh
            qrValue={qrValue}
            stylePreset={stylePreset}
            paused={!pageVisible || lowPowerMode}
          />
          <OrbitControls
            enableZoom={false}
            enablePan={false}
            autoRotate={pageVisible && !lowPowerMode}
            autoRotateSpeed={1.2}
            minPolarAngle={Math.PI / 3}
            maxPolarAngle={(Math.PI * 2) / 3}
          />
        </Canvas>
      </div>
    </ThreeCanvasBoundary>
  );
}

export default SmartTagPreview3D;
