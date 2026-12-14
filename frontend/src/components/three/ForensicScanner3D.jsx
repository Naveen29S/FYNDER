/* eslint-disable react/no-unknown-property */
import { useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  ThreeCanvasBoundary,
  attachWebGLContextHandlers,
  detectWebGLSupport,
  usePageVisible
} from "./ThreeCanvasBoundary.jsx";

const STATUS_COLORS = {
  scanning: { primary: "#10B981", secondary: "#6EE7B7", core: "#0D2B24" },
  verified: { primary: "#34D399", secondary: "#E2B45C", core: "#0C3326" },
  rejected: { primary: "#F43F5E", secondary: "#FDA4AF", core: "#2E0E18" }
};

function ScannerScene({ status = "scanning", paused = false }) {
  const outerRef = useRef(null);
  const innerRef = useRef(null);
  const laserRef = useRef(null);
  const primaryColorRef = useRef(new THREE.Color(STATUS_COLORS.scanning.primary));
  const secondaryColorRef = useRef(new THREE.Color(STATUS_COLORS.scanning.secondary));
  const wireframeMatRef = useRef(null);
  const coreMatRef = useRef(null);
  const laserMatRef = useRef(null);

  useFrame((state, delta) => {
    const palette = STATUS_COLORS[status] || STATUS_COLORS.scanning;
    const targetPrimary = new THREE.Color(palette.primary);
    const targetSecondary = new THREE.Color(palette.secondary);

    primaryColorRef.current.lerp(targetPrimary, Math.min(1, delta * 5));
    secondaryColorRef.current.lerp(targetSecondary, Math.min(1, delta * 5));

    if (wireframeMatRef.current) {
      wireframeMatRef.current.color.copy(primaryColorRef.current);
      wireframeMatRef.current.emissive.copy(primaryColorRef.current);
    }
    if (coreMatRef.current) {
      coreMatRef.current.color.copy(primaryColorRef.current);
      coreMatRef.current.emissive.copy(secondaryColorRef.current);
    }
    if (laserMatRef.current) {
      laserMatRef.current.color.copy(secondaryColorRef.current);
      laserMatRef.current.opacity = status === "scanning" ? 0.55 : 0.18;
    }

    if (paused) return;
    const t = state.clock.getElapsedTime();
    const spinSpeed = status === "scanning" ? 0.55 : status === "verified" ? 0.3 : 0.18;

    if (outerRef.current) {
      outerRef.current.rotation.y += delta * spinSpeed;
      outerRef.current.rotation.x = Math.sin(t * 0.45) * 0.25;
    }
    if (innerRef.current) {
      innerRef.current.rotation.y -= delta * (spinSpeed * 1.4);
      innerRef.current.rotation.z += delta * 0.28;
    }
    if (laserRef.current) {
      laserRef.current.position.y =
        status === "scanning" ? Math.sin(t * 2.2) * 1.05 : 0;
      laserRef.current.rotation.z = status === "verified" ? Math.PI * 0.0 : 0;
    }
  });

  return (
    <>
      <ambientLight intensity={0.45} color="#e2f8ef" />
      <directionalLight position={[3, 4, 5]} intensity={1.4} color="#fff5dd" />
      <pointLight position={[0, 1.8, 2.5]} intensity={1.3} color="#10B981" distance={8} />

      <group>
        {/* Wireframe forensic prism / icosahedron */}
        <mesh ref={outerRef}>
          <icosahedronGeometry args={[1.25, 0]} />
          <meshStandardMaterial
            ref={wireframeMatRef}
            color="#10B981"
            emissive="#10B981"
            emissiveIntensity={0.7}
            wireframe
            transparent
            opacity={0.9}
          />
        </mesh>

        {/* Inner faceted core */}
        <mesh ref={innerRef} scale={0.56}>
          <octahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            ref={coreMatRef}
            color="#10B981"
            emissive="#6EE7B7"
            emissiveIntensity={0.85}
            metalness={0.55}
            roughness={0.2}
            transparent
            opacity={0.82}
          />
        </mesh>

        {/* Oscillating laser scan plane */}
        <mesh ref={laserRef} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.1, 1.55, 48]} />
          <meshBasicMaterial
            ref={laserMatRef}
            color="#6EE7B7"
            side={THREE.DoubleSide}
            transparent
            opacity={0.55}
          />
        </mesh>
      </group>
    </>
  );
}

function ForensicFallbackSvg({ status = "scanning", className = "" }) {
  const stroke =
    status === "rejected" ? "#F43F5E" : status === "verified" ? "#E2B45C" : "#10B981";
  return (
    <div
      className={`flex items-center justify-center bg-[#050E0C]/70 ${className}`}
      role="img"
      aria-label={`Forensic scanner status: ${status}`}
    >
      <svg viewBox="0 0 120 120" className="h-28 w-28">
        <polygon
          points="60,12 104,36 104,84 60,108 16,84 16,36"
          fill="rgba(16,185,129,0.08)"
          stroke={stroke}
          strokeWidth="2"
        />
        <polygon
          points="60,28 88,60 60,92 32,60"
          fill="none"
          stroke={stroke}
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />
        <line x1="20" y1="60" x2="100" y2="60" stroke={stroke} strokeWidth="1.5" opacity="0.7" />
      </svg>
    </div>
  );
}

export function ForensicScanner3D({
  status = "scanning",
  lowPowerMode = false,
  className = "h-44 w-full",
  fallback
}) {
  const pageVisible = usePageVisible();
  const [webglOk] = useState(() => detectWebGLSupport());
  const [contextLost, setContextLost] = useState(false);

  if (!webglOk || lowPowerMode || contextLost) {
    return fallback || <ForensicFallbackSvg status={status} className={className} />;
  }

  return (
    <ThreeCanvasBoundary
      fallback={fallback || <ForensicFallbackSvg status={status} className={className} />}
      className={className}
    >
      <div className={className}>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 0.3, 4.1], fov: 40 }}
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
          <ScannerScene status={status} paused={!pageVisible || lowPowerMode} />
        </Canvas>
      </div>
    </ThreeCanvasBoundary>
  );
}

export default ForensicScanner3D;
