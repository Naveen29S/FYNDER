import { Component, Suspense } from "react";

class ModelErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    // Gracefully falls back to procedural geometry.
  }

  render() {
    if (this.state.failed) {
      return this.props.fallback ?? null;
    }
    return this.props.children;
  }
}

/**
 * Safe wrapper for loading optional external 3D assets (GLTF/GLB)
 * that always falls back cleanly to procedural geometry on error or suspense.
 */
export function ModelAssetLoader({ fallback = null, loading = null, children }) {
  return (
    <ModelErrorBoundary fallback={fallback}>
      <Suspense fallback={loading ?? fallback}>{children}</Suspense>
    </ModelErrorBoundary>
  );
}

export default ModelAssetLoader;
