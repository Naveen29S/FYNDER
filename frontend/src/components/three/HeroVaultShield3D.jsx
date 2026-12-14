/* eslint-disable react/no-unknown-property */
import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  DefaultShieldFallbackSvg,
  ThreeCanvasBoundary,
  attachWebGLContextHandlers,
  detectWebGLSupport,
  usePageVisible
} from "./ThreeCanvasBoundary.jsx";

function createShieldShape() {
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.38);
  shape.lineTo(1.02, 0.96);
  shape.lineTo(0.92, -0.18);
  shape.quadraticCurveTo(0.84, -0.82, 0, -1.36);
  shape.quadraticCurveTo(-0.84, -0.82, -0.92, -0.18);
  shape.lineTo(-1.02, 0.96);
  shape.closePath();
  return shape;
}

const NODE_POSITIONS = [
  [1.75, 0.85, 0.25],
  [-1.82, 0.62, -0.15],
  [1.48, -1.05, -0.25],
  [-1.42, -1.12, 0.3],
  [0.2, 1.72, -0.35],
  [-0.35, -1.68, -0.2]
];

function VaultShieldScene({ paused }) {
  const rootRef = useRef(null);
  const ringARef = useRef(null);
  const ringBRef = useRef(null);
  const crystalRef = useRef(null);
  const nodesRef = useRef(null);

  const { shieldGeo, trimGeo } = useMemo(() => {
    const outer = createShieldShape();
    const shield = new THREE.ExtrudeGeometry(outer, {
      depth: 0.24,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 16
    });
    shield.center();

    const trimShape = createShieldShape();
    const hole = new THREE.Path();
    hole.moveTo(0, 1.18);
    hole.lineTo(0.85, 0.82);
    hole.lineTo(0.76, -0.16);
    hole.quadraticCurveTo(0.68, -0.68, 0, -1.14);
    hole.quadraticCurveTo(-0.68, -0.68, -0.76, -0.16);
    hole.lineTo(-0.85, 0.82);
    hole.closePath();
    trimShape.holes.push(hole);

    const trim = new THREE.ExtrudeGeometry(trimShape, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.015,
      bevelSegments: 1,
      curveSegments: 16
    });
    trim.center();

    return { shieldGeo: shield, trimGeo: trim };
  }, []);

  useEffect(() => {
    return () => {
      shieldGeo.dispose();
      trimGeo.dispose();
    };
  }, [shieldGeo, trimGeo]);

  useFrame((state, delta) => {
    if (paused) return;
    const t = state.clock.getElapsedTime();
    const targetY = state.pointer.x * 0.32;
    const targetX = -state.pointer.y * 0.18;

    if (rootRef.current) {
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        targetY + Math.sin(t * 0.5) * 0.14,
        Math.min(1, delta * 3.5)
      );
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        targetX + Math.cos(t * 0.4) * 0.05,
        Math.min(1, delta * 3.5)
      );
      rootRef.current.position.y = Math.sin(t * 0.9) * 0.07;
    }
    if (ringARef.current) {
      ringARef.current.rotation.z += delta * 0.28;
      ringARef.current.rotation.x = Math.PI / 2.25;
    }
    if (ringBRef.current) {
      ringBRef.current.rotation.z -= delta * 0.22;
      ringBRef.current.rotation.y = Math.PI / 3.4;
    }
    if (crystalRef.current) {
      crystalRef.current.rotation.y += delta * 0.65;
      crystalRef.current.rotation.x = Math.sin(t * 0.8) * 0.18;
    }
    if (nodesRef.current) {
      nodesRef.current.rotation.y += delta * 0.16;
    }
  });

  return (
    <>
      <ambientLight intensity={0.48} color="#d8f5ea" />
      <directionalLight position={[4, 5, 6]} intensity={1.85} color="#fff3d6" />
      <pointLight position={[-3.5, 2, 3.5]} intensity={1.5} color="#10B981" distance={10} />
      <pointLight position={[2.8, -2, 2.5]} intensity={1.1} color="#E2B45C" distance={9} />

      <group ref={rootRef}>
        {/* Faceted obsidian-emerald shield body */}
        <mesh geometry={shieldGeo} castShadow receiveShadow>
          <meshStandardMaterial
            color="#0A201B"
            metalness={0.72}
            roughness={0.28}
            flatShading
          />
        </mesh>

        {/* Champagne-gold metallic bezel trim */}
        <mesh geometry={trimGeo} position={[0, 0, 0.18]}>
          <meshStandardMaterial
            color="#E2B45C"
            metalness={0.88}
            roughness={0.2}
            emissive="#8F6314"
            emissiveIntensity={0.22}
          />
        </mesh>

        {/* Glowing emerald core crystal */}
        <mesh ref={crystalRef} position={[0, 0.06, 0.28]} scale={[0.42, 0.56, 0.36]}>
          <octahedronGeometry args={[1, 0]} />
          <meshStandardMaterial
            color="#6EE7B7"
            emissive="#10B981"
            emissiveIntensity={1.25}
            metalness={0.25}
            roughness={0.12}
            transparent
            opacity={0.9}
          />
        </mesh>

        {/* Counter-rotating radar ring A */}
        <mesh ref={ringARef}>
          <torusGeometry args={[1.95, 0.018, 12, 72]} />
          <meshStandardMaterial
            color="#10B981"
            emissive="#10B981"
            emissiveIntensity={0.85}
            transparent
            opacity={0.7}
          />
        </mesh>

        {/* Counter-rotating radar ring B */}
        <mesh ref={ringBRef}>
          <torusGeometry args={[1.66, 0.015, 12, 64]} />
          <meshStandardMaterial
            color="#E2B45C"
            emissive="#E2B45C"
            emissiveIntensity={0.55}
            transparent
            opacity={0.62}
          />
        </mesh>

        {/* 6 floating node particles */}
        <group ref={nodesRef}>
          {NODE_POSITIONS.map((pos, index) => (
            <mesh key={index} position={pos}>
              <octahedronGeometry args={[0.075, 0]} />
              <meshStandardMaterial
                color={index % 2 === 0 ? "#6EE7B7" : "#F0CF89"}
                emissive={index % 2 === 0 ? "#10B981" : "#E2B45C"}
                emissiveIntensity={1.1}
                metalness={0.3}
                roughness={0.2}
              />
            </mesh>
          ))}
        </group>
      </group>
    </>
  );
}

export function HeroVaultShield3D({
  lowPowerMode = false,
  className = "h-64 w-full sm:h-72",
  fallback
}) {
  const pageVisible = usePageVisible();
  const [webglOk, setWebglOk] = useState(() => detectWebGLSupport());
  const [contextLost, setContextLost] = useState(false);

  const shouldRenderCanvas = webglOk && !lowPowerMode && !contextLost;

  if (!shouldRenderCanvas) {
    return fallback || <DefaultShieldFallbackSvg className={className} />;
  }

  return (
    <ThreeCanvasBoundary fallback={fallback || <DefaultShieldFallbackSvg className={className} />} className={className}>
      <div className={className}>
        <Canvas
          dpr={[1, 1.5]}
          camera={{ position: [0, 0, 5.2], fov: 40 }}
          frameloop={pageVisible ? "always" : "demand"}
          gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
          onCreated={({ gl }) => {
            const cleanup = attachWebGLContextHandlers(
              gl.domElement,
              () => setContextLost(true),
              () => {
                setContextLost(false);
                setWebglOk(true);
              }
            );
            gl.domElement.__fynderCleanup = cleanup;
          }}
        >
          <VaultShieldScene paused={!pageVisible || lowPowerMode} />
        </Canvas>
      </div>
    </ThreeCanvasBoundary>
  );
}

export default HeroVaultShield3D;
