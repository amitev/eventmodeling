import { useMemo } from 'react';
import { useEdgesStore, useNodesStore, useOptionsStore, useViewportStore } from '@xyflow/react';

export const LOW_ZOOM_THRESHOLD = 0.3;

export function controlVisibilityZoom(viewportWidth) {
  return viewportWidth < 2000 ? 0.65 : 0.9;
}

export function useBoardStore(selector) {
  const domNode = useOptionsStore((s) => s.domNode);
  const viewport = useViewportStore();
  const nodes = useNodesStore();
  const edges = useEdgesStore();
  const state = useMemo(
    () => ({ domNode, ...viewport, ...nodes, ...edges }),
    [domNode, viewport, nodes, edges],
  );
  return selector(state);
}
