import { useMemo } from "react";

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

export function DeterministicQrSvg({ value, size = 148, label = "QR Matrix", className = "" }) {
  const modules = 21;

  const rects = useMemo(() => {
    const seed = value || "FYNDER-QR";
    let state = fnv1aHash(seed);
    const items = [];
    for (let r = 0; r < modules; r += 1) {
      for (let c = 0; c < modules; c += 1) {
        const finder = isFinderCell(r, c, modules);
        let filled = false;
        if (finder !== null) {
          filled = finder;
        } else if (
          (r === 7 && (c < 8 || c >= modules - 8)) ||
          (c === 7 && (r < 8 || r >= modules - 8)) ||
          (r >= modules - 8 && c >= modules - 8 && r < modules - 7 && c < modules - 7)
        ) {
          filled = false;
        } else if (r === 6 || c === 6) {
          filled = (r + c) % 2 === 0;
        } else {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          filled = ((state >>> 24) & 1) === 1;
        }
        if (filled) {
          items.push({ r, c });
        }
      }
    }
    return items;
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`-2 -2 ${modules + 4} ${modules + 4}`}
      role="img"
      aria-label={label}
      className={`rounded-lg bg-white p-1 ${className}`}
    >
      <rect x="-2" y="-2" width={modules + 4} height={modules + 4} fill="#ffffff" />
      {rects.map(({ r, c }) => (
        <rect key={`${r}-${c}`} x={c} y={r} width="1" height="1" fill="#090d16" />
      ))}
    </svg>
  );
}

export function BackendQrSvg({ svgMarkup, fallbackValue, size = 160, className = "" }) {
  const parsed = useMemo(() => {
    if (!svgMarkup || typeof DOMParser === "undefined") return null;
    try {
      const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
      const svgEl = doc.querySelector("svg");
      if (!svgEl) return null;
      const viewBox = svgEl.getAttribute("viewBox") || "0 0 250 250";
      const paths = Array.from(svgEl.querySelectorAll("path")).map((p) => p.getAttribute("d") || "");
      const validPaths = paths.filter(Boolean);
      if (!validPaths.length) return null;
      return { viewBox, paths: validPaths };
    } catch {
      return null;
    }
  }, [svgMarkup]);

  if (!parsed) {
    return <DeterministicQrSvg value={fallbackValue} size={size} className={className} />;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={parsed.viewBox}
      role="img"
      aria-label={`Smart QR ${fallbackValue || ""}`}
      className={`rounded-lg bg-white p-1.5 ${className}`}
    >
      <rect width="100%" height="100%" fill="#ffffff" />
      {parsed.paths.map((d, idx) => (
        <path key={idx} d={d} fill="#090d16" />
      ))}
    </svg>
  );
}
