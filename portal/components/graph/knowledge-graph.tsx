'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Box,
  Compass,
  Download,
  ExternalLink,
  Focus,
  Maximize2,
  Minimize2,
  Orbit,
  Search,
  Waypoints,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
  AlertTriangle,
  Share2,
  Users,
  TrendingUp,
  Quote,
  ArrowUpRight,
  RotateCcw,
  Columns2,
} from 'lucide-react';
import type { EvidencePair, EvidencePost, GraphEdge, GraphEdgeKind, GraphMode, GraphNode, GraphPayload } from '@/lib/graph';
import { createSimulation, projectPoint, screenDeltaToWorld, stepSimulation, type Camera3D, type SimNode, type Simulation } from '@/components/graph/physics';

type Props = {
  initialData: GraphPayload;
  /** Compact mode for embedding on Actor or Narrative detail pages. */
  compact?: boolean;
  /** Default view dimension ('3d' | '2d'). */
  defaultView?: '2d' | '3d';
  /** Optional cluster id highlighted from outside (e.g. clicking a cluster card below). */
  highlightClusterId?: string | null;
  onClearHighlightCluster?: () => void;
};

type ThemePalette = {
  bg: string;
  bgEnd: string;
  fg: string;
  muted: string;
  border: string;
  grid: string;
  isDark: boolean;
};

const COORD_KINDS = new Set<GraphEdgeKind>(['near_duplicate', 'shared_claim', 'hashtag_burst']);
/** Nodes labelled without zooming in: the most connected. */
const LABELLED_HUBS = 45;

function nodeColor(n: GraphNode): { base: string; glow: string; rim: string } {
  if (n.kind === 'narrative') {
    if (n.trend === 'rising' || n.trend === 'new') return { base: '#0ea5e9', glow: 'rgba(14, 165, 233, 0.45)', rim: '#7dd3fc' };
    return { base: '#3b82f6', glow: 'rgba(59, 130, 246, 0.35)', rim: '#93c5fd' };
  }
  if (n.kind === 'claim') {
    if (n.veracity === 'REFUTED') return { base: '#e11d48', glow: 'rgba(225, 29, 72, 0.4)', rim: '#fda4af' };
    if (n.veracity === 'MISLEADING') return { base: '#f97316', glow: 'rgba(249, 115, 22, 0.4)', rim: '#fdba74' };
    if (n.veracity === 'SUPPORTED') return { base: '#10b981', glow: 'rgba(16, 185, 129, 0.35)', rim: '#6ee7b7' };
    return { base: '#8b5cf6', glow: 'rgba(139, 92, 246, 0.38)', rim: '#c4b5fd' };
  }
  // actor
  switch (n.stance) {
    case 'HOSTILE':
      return { base: '#ef4444', glow: 'rgba(239, 68, 68, 0.48)', rim: '#fca5a5' };
    case 'CRITICAL':
      return { base: '#f59e0b', glow: 'rgba(245, 158, 11, 0.4)', rim: '#fcd34d' };
    case 'SUPPORTIVE':
      return { base: '#10b981', glow: 'rgba(16, 185, 129, 0.42)', rim: '#6ee7b7' };
    case 'NEUTRAL':
      return { base: '#64748b', glow: 'rgba(100, 116, 139, 0.3)', rim: '#cbd5e1' };
    default:
      return { base: '#94a3b8', glow: 'rgba(148, 163, 184, 0.28)', rim: '#e2e8f0' };
  }
}

function edgeColor(e: GraphEdge, isDark: boolean): string {
  if (COORD_KINDS.has(e.kind)) return '#f43f5e';
  if (e.kind === 'co_narrative') return isDark ? 'rgba(245, 158, 11, 0.45)' : 'rgba(217, 119, 6, 0.42)';
  if (e.kind === 'claim_in_narrative') return isDark ? 'rgba(139, 92, 246, 0.5)' : 'rgba(124, 58, 237, 0.42)';
  if (e.flag > 0) return 'rgba(239, 68, 68, 0.65)';
  if (e.rebut >= e.amplify && e.rebut > 0) return 'rgba(245, 158, 11, 0.62)';
  if (e.amplify > 0) return 'rgba(16, 185, 129, 0.58)';
  return isDark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(100, 116, 139, 0.36)';
}

function edgeLabel(kind: GraphEdgeKind): string {
  switch (kind) {
    case 'drives': return 'Drives narrative';
    case 'pushes_claim': return 'Pushes claim';
    case 'claim_in_narrative': return 'Claim in narrative';
    case 'near_duplicate': return 'Coordinated near-duplicate';
    case 'shared_claim': return 'Coordinated shared claim';
    case 'hashtag_burst': return 'Coordinated hashtag burst';
    case 'co_narrative': return 'Co-narrative bridge';
  }
}

function readThemePalette(): ThemePalette {
  if (typeof window === 'undefined') {
    return { bg: '#0b1220', bgEnd: '#060a14', fg: '#f8fafc', muted: '#94a3b8', border: '#334155', grid: 'rgba(148,163,184,0.1)', isDark: true };
  }
  const el = document.documentElement;
  const cs = getComputedStyle(el);
  const bg = cs.getPropertyValue('--card').trim() || '#0f172a';
  const pageBg = cs.getPropertyValue('--background').trim() || '#020617';
  const fg = cs.getPropertyValue('--foreground').trim() || '#f8fafc';
  const muted = cs.getPropertyValue('--muted-foreground').trim() || '#94a3b8';
  const border = cs.getPropertyValue('--border').trim() || '#334155';
  const isDark =
    el.classList.contains('theme-dark') ||
    el.classList.contains('theme-darker') ||
    el.classList.contains('theme-solarized') ||
    el.classList.contains('theme-green');
  return {
    bg: pageBg,
    bgEnd: bg,
    fg,
    muted,
    border,
    grid: isDark ? 'rgba(148, 163, 184, 0.11)' : 'rgba(15, 23, 42, 0.08)',
    isDark,
  };
}

/** Distance from point (px, py) to segment (x1, y1)-(x2, y2). */
function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function KnowledgeGraph({
  initialData,
  compact = false,
  defaultView = '3d',
  highlightClusterId = null,
  onClearHighlightCluster,
}: Props) {
  const [data, setData] = useState<GraphPayload>(initialData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Filter controls
  const [days, setDays] = useState<number>(initialData.query.days);
  const [mode, setMode] = useState<GraphMode>(initialData.query.mode);
  const [stance, setStance] = useState<string>(initialData.query.stance);
  const [action, setAction] = useState<string>(initialData.query.action);

  // Visual / interaction controls
  const [view, setView] = useState<'2d' | '3d'>(defaultView);
  const [autoOrbit, setAutoOrbit] = useState<boolean>(defaultView === '3d');
  // Off by default: faster to draw; hover and selection still label what you look at.
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [showParticles, setShowParticles] = useState<boolean>(true);
  const [egoOnly, setEgoOnly] = useState<boolean>(false);
  const [fullscreen, setFullscreen] = useState<boolean>(false);
  const [search, setSearch] = useState<string>('');
  const [searchOpen, setSearchOpen] = useState<boolean>(false);

  // Selection & hover
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    initialData.query.focusEntityId
      ? `entity:${initialData.query.focusEntityId}`
      : initialData.query.focusNarrative
        ? `narrative:${initialData.query.focusNarrative}`
        : null,
  );
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  // A coordination edge's paired posts, side by side over the graph.
  const [compareEdgeId, setCompareEdgeId] = useState<string | null>(null);
  const [hoveredNode, setHoveredNode] = useState<{ node: GraphNode; x: number; y: number } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const simRef = useRef<Simulation | null>(null);
  const paletteRef = useRef<ThemePalette>(readThemePalette());

  // Mutable animation & camera refs (keeps 60fps loop zero-allocation / no React re-renders per frame)
  const camRef = useRef<Camera3D>({
    yaw: 0.42,
    pitch: 0.24,
    zoom: compact ? 0.92 : 1.05,
    panX: 0,
    panY: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
  });
  const camGoalRef = useRef<{ targetX: number; targetY: number; targetZ: number; zoom?: number } | null>(null);
  const velocityRef = useRef<{ yaw: number; pitch: number }>({ yaw: 0, pitch: 0 });
  const zMixRef = useRef<number>(defaultView === '3d' ? 1 : 0);
  const viewRef = useRef<'2d' | '3d'>(view);
  const autoOrbitRef = useRef<boolean>(autoOrbit);
  const showLabelsRef = useRef<boolean>(showLabels);
  const showParticlesRef = useRef<boolean>(showParticles);
  const egoOnlyRef = useRef<boolean>(egoOnly);
  const selectedNodeRef = useRef<string | null>(selectedNodeId);
  const selectedEdgeRef = useRef<string | null>(selectedEdgeId);
  const hoveredNodeRef = useRef<string | null>(null);
  const highlightClusterRef = useRef<string | null>(highlightClusterId);
  const projectedRef = useRef<Map<string, { sx: number; sy: number; depth: number; scale: number; r: number; node: SimNode }>>(new Map());

  viewRef.current = view;
  autoOrbitRef.current = autoOrbit;
  showLabelsRef.current = showLabels;
  showParticlesRef.current = showParticles;
  egoOnlyRef.current = egoOnly;
  selectedNodeRef.current = selectedNodeId;
  selectedEdgeRef.current = selectedEdgeId;
  highlightClusterRef.current = highlightClusterId;

  // Adjacency lookup for fast 1-hop ego highlighting and inspector
  const adjacency = useMemo(() => {
    const neighbors = new Map<string, Set<string>>();
    const nodeEdges = new Map<string, GraphEdge[]>();
    for (const n of data.nodes) {
      neighbors.set(n.id, new Set());
      nodeEdges.set(n.id, []);
    }
    for (const e of data.edges) {
      neighbors.get(e.source)?.add(e.target);
      neighbors.get(e.target)?.add(e.source);
      nodeEdges.get(e.source)?.push(e);
      nodeEdges.get(e.target)?.push(e);
    }
    return { neighbors, nodeEdges };
  }, [data]);
  // Labels for the hubs only (the most connected nodes); the rest on hover, selection or zoom, so a
  // graph of hundreds of nodes stays readable.
  const labelled = useMemo(() => new Set([...data.nodes].sort((a, b) => b.metrics.degree - a.metrics.degree || b.metrics.items - a.metrics.items).slice(0, LABELLED_HUBS).map((n) => n.id)), [data.nodes]);
  const labelledRef = useRef(labelled);
  labelledRef.current = labelled;
  const adjacencyRef = useRef(adjacency);
  adjacencyRef.current = adjacency;

  const nodeById = useMemo(() => new Map(data.nodes.map((n) => [n.id, n])), [data.nodes]);
  const edgeById = useMemo(() => new Map(data.edges.map((e) => [e.id, e])), [data.edges]);

  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) ?? null : null;
  const selectedEdge = selectedEdgeId ? edgeById.get(selectedEdgeId) ?? null : null;
  const compareEdge = compareEdgeId ? edgeById.get(compareEdgeId) ?? null : null;

  // Search matches
  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    return data.nodes
      .filter((n) => n.label.toLowerCase().includes(q) || n.sublabel.toLowerCase().includes(q) || n.refId.toLowerCase().includes(q))
      .sort((a, b) => b.metrics.degree - a.metrics.degree)
      .slice(0, 10);
  }, [data.nodes, search]);

  // Refetch graph data when filters change
  const fetchGraph = useCallback(
    async (next: { days: number; mode: GraphMode; stance: string; action: string }) => {
      setLoading(true);
      setError(null);
      try {
        const sp = new URLSearchParams({
          days: String(next.days),
          mode: next.mode,
          stance: next.stance,
          action: next.action,
        });
        if (initialData.query.focusEntityId) sp.set('focusEntityId', initialData.query.focusEntityId);
        if (initialData.query.focusNarrative) sp.set('focusNarrative', initialData.query.focusNarrative);
        const res = await fetch(`/api/network/graph?${sp.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Could not load graph data');
        const payload = (await res.json()) as GraphPayload;
        setData(payload);
        setSelectedEdgeId(null);
        setCompareEdgeId(null);
        if (selectedNodeRef.current && !payload.nodes.some((n) => n.id === selectedNodeRef.current)) {
          setSelectedNodeId(null);
          setEgoOnly(false);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load graph');
      } finally {
        setLoading(false);
      }
    },
    [initialData.query.focusEntityId, initialData.query.focusNarrative],
  );

  // Rebuild simulation whenever `data` updates
  useEffect(() => {
    const focusId = data.query.focusEntityId
      ? `entity:${data.query.focusEntityId}`
      : data.query.focusNarrative
        ? `narrative:${data.query.focusNarrative}`
        : null;
    const sim = createSimulation(data.nodes, data.edges, focusId);
    // Warm up 45 ticks synchronously so the graph opens already well-structured
    for (let i = 0; i < 45; i++) stepSimulation(sim, viewRef.current === '3d');
    simRef.current = sim;
  }, [data]);

  // Fly camera to a specific node
  const flyToNode = useCallback((nodeId: string) => {
    const simNode = simRef.current?.byId.get(nodeId);
    if (!simNode) return;
    setSelectedNodeId(nodeId);
    setSelectedEdgeId(null);
    setAutoOrbit(false);
    camGoalRef.current = {
      targetX: simNode.x,
      targetY: simNode.y,
      targetZ: simNode.z,
      zoom: Math.max(camRef.current.zoom, 1.35),
    };
  }, []);

  // Re-heat physics when toggling 2D <-> 3D so nodes expand cleanly into 3D or flatten into 2D
  const toggleView = useCallback((next: '2d' | '3d') => {
    setView(next);
    setAutoOrbit(next === '3d');
    if (simRef.current) simRef.current.alpha = Math.max(simRef.current.alpha, 0.55);
  }, []);

  const fitView = useCallback(() => {
    camGoalRef.current = { targetX: 0, targetY: 0, targetZ: 0, zoom: compact ? 0.92 : 1.05 };
    camRef.current.panX = 0;
    camRef.current.panY = 0;
  }, [compact]);

  const exportPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `erena-knowledge-graph-${viewRef.current}-${new Date().toISOString().slice(0, 10)}.png`;
    a.click();
  }, []);

  // Observe theme changes on <html> class attribute so canvas colors stay in sync with all 8 themes
  useEffect(() => {
    paletteRef.current = readThemePalette();
    const obs = new MutationObserver(() => {
      paletteRef.current = readThemePalette();
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  // Escape exits fullscreen or clears selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (compareEdgeId) setCompareEdgeId(null);
        else if (fullscreen) setFullscreen(false);
        else {
          setSelectedNodeId(null);
          setSelectedEdgeId(null);
          setEgoOnly(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, compareEdgeId]);

  // Main 60fps Canvas render & physics loop + pointer interactions
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = container.clientWidth;
    let height = container.clientHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = container.clientWidth;
      height = container.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    // Pointer interaction state
    let draggingNode: SimNode | null = null;
    // The dragged node's direct neighbours, and among them those linked to nothing else: they
    // move with it as one piece (its subnet), the others follow through their links.
    let dragNeighbours: SimNode[] = [];
    let dragLeaves: SimNode[] = [];
    let dragMode: 'none' | 'node' | 'orbit' | 'pan' = 'none';
    let lastX = 0;
    let lastY = 0;
    let downX = 0;
    let downY = 0;
    let moved = false;

    const hitTestNode = (mx: number, my: number): SimNode | null => {
      let best: { node: SimNode; depth: number } | null = null;
      for (const p of projectedRef.current.values()) {
        const hitR = Math.max(11, p.r + 4);
        const d = Math.hypot(mx - p.sx, my - p.sy);
        if (d <= hitR && (!best || p.depth > best.depth)) {
          best = { node: p.node, depth: p.depth };
        }
      }
      return best?.node ?? null;
    };

    const hitTestEdge = (mx: number, my: number): GraphEdge | null => {
      const sim = simRef.current;
      if (!sim) return null;
      let best: { edge: GraphEdge; dist: number } | null = null;
      for (const e of sim.edges) {
        const pa = projectedRef.current.get(e.source.id);
        const pb = projectedRef.current.get(e.target.id);
        if (!pa || !pb) continue;
        const d = distToSegment(mx, my, pa.sx, pa.sy, pb.sx, pb.sy);
        if (d < 7 && (!best || d < best.dist)) best = { edge: e.data, dist: d };
      }
      return best?.edge ?? null;
    };

    const pointerPos = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { mx: e.clientX - rect.left, my: e.clientY - rect.top };
    };

    const onPointerDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      const { mx, my } = pointerPos(e);
      lastX = downX = mx;
      lastY = downY = my;
      moved = false;
      camGoalRef.current = null;
      velocityRef.current = { yaw: 0, pitch: 0 };

      const hit = hitTestNode(mx, my);
      if (hit && e.button === 0) {
        draggingNode = hit;
        hit.pinned = true;
        const sim = simRef.current;
        const degree = new Map<string, number>();
        const near = new Set<SimNode>();
        for (const ed of sim?.edges ?? []) {
          degree.set(ed.source.id, (degree.get(ed.source.id) ?? 0) + 1);
          degree.set(ed.target.id, (degree.get(ed.target.id) ?? 0) + 1);
          if (ed.source === hit) near.add(ed.target);
          else if (ed.target === hit) near.add(ed.source);
        }
        dragNeighbours = [...near];
        dragLeaves = dragNeighbours.filter((nb) => (degree.get(nb.id) ?? 0) <= 1 && !nb.pinned);
        dragMode = 'node';
        if (simRef.current) simRef.current.alpha = Math.max(simRef.current.alpha, 0.35);
      } else if (viewRef.current === '3d' && !e.shiftKey && e.button === 0) {
        dragMode = 'orbit';
        setAutoOrbit(false);
      } else {
        dragMode = 'pan';
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const { mx, my } = pointerPos(e);
      const dx = mx - lastX;
      const dy = my - lastY;
      lastX = mx;
      lastY = my;

      if (dragMode !== 'none') {
        if (Math.hypot(mx - downX, my - downY) > 4) moved = true;
        if (dragMode === 'node' && draggingNode) {
          const p = projectedRef.current.get(draggingNode.id);
          const delta = screenDeltaToWorld(dx, dy, p?.scale ?? 1, camRef.current, zMixRef.current);
          for (const nd of [draggingNode, ...dragLeaves]) {
            nd.x += delta.wx;
            nd.y += delta.wy;
            nd.z += delta.wz;
          }
          if (simRef.current) simRef.current.alpha = Math.max(simRef.current.alpha, 0.25);
        } else if (dragMode === 'orbit') {
          camRef.current.yaw += dx * 0.0065;
          camRef.current.pitch = Math.max(-1.35, Math.min(1.35, camRef.current.pitch + dy * 0.0065));
          velocityRef.current = { yaw: dx * 0.0032, pitch: dy * 0.0025 };
        } else if (dragMode === 'pan') {
          camRef.current.panX += dx;
          camRef.current.panY += dy;
        }
        return;
      }

      // Hover hit-test
      const hit = hitTestNode(mx, my);
      const nextHoverId = hit?.id ?? null;
      if (nextHoverId !== hoveredNodeRef.current) {
        hoveredNodeRef.current = nextHoverId;
        canvas.style.cursor = hit ? 'pointer' : viewRef.current === '3d' ? 'grab' : 'move';
      }
      if (hit) {
        setHoveredNode({ node: hit.data, x: mx, y: my });
      } else {
        setHoveredNode((prev) => (prev ? null : prev));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (draggingNode) {
        // A node dragged somewhere stays there with its relations, so a subnet can be pulled apart
        // (a reload or a new filter starts fresh); a node only clicked is not pinned.
        if (!moved) draggingNode.pinned = false;
        else for (const nb of dragNeighbours) { nb.pinned = true; nb.vx = 0; nb.vy = 0; nb.vz = 0; }
        draggingNode = null;
        dragNeighbours = [];
        dragLeaves = [];
      }
      const wasClick = !moved;
      dragMode = 'none';
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);

      if (wasClick) {
        const { mx, my } = pointerPos(e);
        const hitN = hitTestNode(mx, my);
        if (hitN) {
          setSelectedNodeId(hitN.id);
          setSelectedEdgeId(null);
          setAutoOrbit(false);
          camGoalRef.current = { targetX: hitN.x, targetY: hitN.y, targetZ: hitN.z };
        } else {
          const hitE = hitTestEdge(mx, my);
          if (hitE) {
            setSelectedEdgeId(hitE.id);
            setCompareEdgeId(hitE.pairs?.length ? hitE.id : null);
            setSelectedNodeId(null);
            setEgoOnly(false);
          } else {
            setSelectedNodeId(null);
            setSelectedEdgeId(null);
            setEgoOnly(false);
          }
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const prevZoom = camRef.current.zoom;
      const nextZoom = Math.max(0.28, Math.min(3.6, prevZoom * factor));
      // Zoom toward cursor in 2D mode
      if (zMixRef.current < 0.2) {
        const rect = canvas.getBoundingClientRect();
        const cx = e.clientX - rect.left - width / 2 - camRef.current.panX;
        const cy = e.clientY - rect.top - height / 2 - camRef.current.panY;
        const ratio = nextZoom / prevZoom;
        camRef.current.panX -= cx * (ratio - 1);
        camRef.current.panY -= cy * (ratio - 1);
      }
      camRef.current.zoom = nextZoom;
      camGoalRef.current = null;
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('contextmenu', onContextMenu);

    let raf = 0;
    let tick = 0;

    const render = () => {
      tick++;
      const sim = simRef.current;
      const pal = paletteRef.current;
      const targetZMix = viewRef.current === '3d' ? 1 : 0;
      zMixRef.current += (targetZMix - zMixRef.current) * 0.11;
      if (Math.abs(targetZMix - zMixRef.current) < 0.002) zMixRef.current = targetZMix;
      const zMix = zMixRef.current;

      // Camera inertia, auto-orbit, and smooth fly-to
      const cam = camRef.current;
      if (dragMode !== 'orbit') {
        if (autoOrbitRef.current && zMix > 0.5) {
          cam.yaw += 0.0024;
        } else {
          cam.yaw += velocityRef.current.yaw;
          cam.pitch = Math.max(-1.35, Math.min(1.35, cam.pitch + velocityRef.current.pitch));
          velocityRef.current.yaw *= 0.92;
          velocityRef.current.pitch *= 0.92;
        }
      }
      if (camGoalRef.current) {
        const g = camGoalRef.current;
        cam.targetX += (g.targetX - cam.targetX) * 0.1;
        cam.targetY += (g.targetY - cam.targetY) * 0.1;
        cam.targetZ += (g.targetZ - cam.targetZ) * 0.1;
        if (g.zoom != null) cam.zoom += (g.zoom - cam.zoom) * 0.1;
        if (
          Math.abs(g.targetX - cam.targetX) < 0.4 &&
          Math.abs(g.targetY - cam.targetY) < 0.4 &&
          Math.abs(g.targetZ - cam.targetZ) < 0.4 &&
          (g.zoom == null || Math.abs(g.zoom - cam.zoom) < 0.01)
        ) {
          camGoalRef.current = null;
        }
      }

      if (sim) stepSimulation(sim, viewRef.current === '3d');

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background subtle radial gradient
      const bgGrad = ctx.createRadialGradient(width * 0.5, height * 0.45, 20, width * 0.5, height * 0.5, Math.max(width, height) * 0.78);
      bgGrad.addColorStop(0, pal.bgEnd);
      bgGrad.addColorStop(1, pal.bg);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, width, height);

      // Subtle 3D equatorial constellation rings for depth perception
      if (zMix > 0.08) {
        ctx.save();
        ctx.strokeStyle = pal.grid;
        ctx.lineWidth = 1;
        for (const ringR of [140, 270]) {
          ctx.beginPath();
          let started = false;
          for (let a = 0; a <= 64; a++) {
            const ang = (a / 64) * Math.PI * 2;
            const pt = projectPoint(Math.cos(ang) * ringR, 95, Math.sin(ang) * ringR, cam, width, height, zMix);
            if (!pt.visible) { started = false; continue; }
            if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
            else ctx.lineTo(pt.sx, pt.sy);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      if (sim && sim.nodes.length > 0) {
        const activeFocusId = hoveredNodeRef.current ?? selectedNodeRef.current;
        const focusNeighbors = activeFocusId ? adjacencyRef.current.neighbors.get(activeFocusId) : null;
        const hlCluster = highlightClusterRef.current;
        const egoFilter = egoOnlyRef.current && selectedNodeRef.current;
        const egoSet = egoFilter ? adjacencyRef.current.neighbors.get(egoFilter) : null;

        // Project all nodes
        const projMap = new Map<string, { sx: number; sy: number; depth: number; scale: number; r: number; node: SimNode }>();
        for (const node of sim.nodes) {
          if (egoFilter && node.id !== egoFilter && !egoSet?.has(node.id)) continue;
          const p = projectPoint(node.x, node.y, node.z, cam, width, height, zMix);
          if (!p.visible) continue;
          const r = Math.max(3, node.radius * Math.min(2.2, Math.max(0.45, p.scale)));
          projMap.set(node.id, { sx: p.sx, sy: p.sy, depth: p.depth, scale: p.scale, r, node });
        }
        projectedRef.current = projMap;

        // Draw edges first (depth-faded)
        const time = tick * 0.015;
        for (const e of sim.edges) {
          const pa = projMap.get(e.source.id);
          const pb = projMap.get(e.target.id);
          if (!pa || !pb) continue;

          const isSelectedEdge = selectedEdgeRef.current === e.id;
          const touchesFocus = activeFocusId ? e.source.id === activeFocusId || e.target.id === activeFocusId : true;
          const inHlCluster = hlCluster ? e.data.meta?.clusterId === hlCluster : true;
          const isCoord = COORD_KINDS.has(e.data.kind);

          const dimmed = (activeFocusId && !touchesFocus) || (hlCluster && !inHlCluster);
          const avgDepth = (pa.depth + pb.depth) * 0.5;
          const depthAlpha = zMix > 0.1 ? Math.max(0.2, Math.min(1, 0.72 + avgDepth / 550)) : 0.85;
          const alpha = isSelectedEdge ? 1 : dimmed ? 0.08 : depthAlpha * (isCoord ? 0.92 : 0.62);

          // Gentle curve offset for visual separation
          const mx = (pa.sx + pb.sx) * 0.5;
          const my = (pa.sy + pb.sy) * 0.5;
          const dx = pb.sx - pa.sx;
          const dy = pb.sy - pa.sy;
          const curve = isCoord ? 0.12 : 0.06;
          const cx = mx - dy * curve;
          const cy = my + dx * curve;

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = isSelectedEdge ? '#ffffff' : edgeColor(e.data, pal.isDark);
          ctx.lineWidth = isSelectedEdge ? 3.2 : Math.min(4.2, (isCoord ? 1.8 : 1.0) + Math.log1p(e.data.weight) * 0.65);
          if (isCoord) ctx.setLineDash([5, 4]);
          else if (e.data.kind === 'co_narrative') ctx.setLineDash([2, 4]);

          ctx.beginPath();
          ctx.moveTo(pa.sx, pa.sy);
          ctx.quadraticCurveTo(cx, cy, pb.sx, pb.sy);
          ctx.stroke();

          // Animated directional signal particles on coordination & high-intensity edges
          if (showParticlesRef.current && !dimmed && (isCoord || e.data.rebut >= 2 || e.data.flag >= 1 || isSelectedEdge)) {
            const count = isCoord ? 2 : 1;
            const speed = isCoord ? 0.42 : 0.24;
            ctx.setLineDash([]);
            ctx.fillStyle = isCoord ? '#fb7185' : e.data.flag > 0 ? '#f87171' : '#fbbf24';
            for (let k = 0; k < count; k++) {
              const t = (time * speed + k / count + (e.source.id.charCodeAt(0) % 7) * 0.13) % 1;
              const inv = 1 - t;
              const px = inv * inv * pa.sx + 2 * inv * t * cx + t * t * pb.sx;
              const py = inv * inv * pa.sy + 2 * inv * t * cy + t * t * pb.sy;
              ctx.beginPath();
              ctx.arc(px, py, isCoord ? 2.6 : 2.0, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // Depth-sort nodes back-to-front (painter's algorithm)
        const sorted = [...projMap.values()].sort((a, b) => a.depth - b.depth);

        for (const p of sorted) {
          const n = p.node.data;
          const colors = nodeColor(n);
          const isSelected = selectedNodeRef.current === n.id;
          const isHovered = hoveredNodeRef.current === n.id;
          const isNeighbor = activeFocusId ? focusNeighbors?.has(n.id) : false;
          const inHlCluster = hlCluster ? n.clusterIds.includes(hlCluster) : true;
          const dimmed = (activeFocusId && !isSelected && !isHovered && !isNeighbor) || (hlCluster && !inHlCluster);

          const depthFactor = zMix > 0.1 ? Math.max(0.32, Math.min(1, 0.78 + p.depth / 480)) : 1;
          const nodeAlpha = dimmed ? 0.14 : depthFactor;

          ctx.save();
          ctx.globalAlpha = nodeAlpha;

          // Outer glow / halo for selected, hovered, flagged, or cluster members
          if ((isSelected || isHovered || n.flagged || n.clusterIds.length > 0) && !dimmed) {
            const pulse = isSelected || n.flagged ? 1 + Math.sin(tick * 0.08) * 0.14 : 1;
            const haloR = p.r * (isSelected || isHovered ? 2.1 : 1.65) * pulse;
            const glowGrad = ctx.createRadialGradient(p.sx, p.sy, p.r * 0.4, p.sx, p.sy, haloR);
            glowGrad.addColorStop(0, n.flagged ? 'rgba(244, 63, 94, 0.55)' : colors.glow);
            glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = glowGrad;
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, haloR, 0, Math.PI * 2);
            ctx.fill();
          }

          // Shape by node kind with 3D specular shading
          const fillGrad = ctx.createRadialGradient(
            p.sx - p.r * 0.32,
            p.sy - p.r * 0.32,
            p.r * 0.12,
            p.sx,
            p.sy,
            p.r * 1.05,
          );
          fillGrad.addColorStop(0, colors.rim);
          fillGrad.addColorStop(0.42, colors.base);
          fillGrad.addColorStop(1, pal.isDark ? '#0b1120' : colors.base);
          ctx.fillStyle = fillGrad;

          if (n.kind === 'narrative') {
            // Faceted diamond
            const r = p.r * 1.15;
            ctx.beginPath();
            ctx.moveTo(p.sx, p.sy - r);
            ctx.lineTo(p.sx + r, p.sy);
            ctx.lineTo(p.sx, p.sy + r);
            ctx.lineTo(p.sx - r, p.sy);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = isSelected || isHovered ? '#ffffff' : colors.rim;
            ctx.lineWidth = isSelected || isHovered ? 2.2 : 1.1;
            ctx.stroke();
          } else if (n.kind === 'claim') {
            // Hexagon
            const r = p.r * 1.08;
            ctx.beginPath();
            for (let k = 0; k < 6; k++) {
              const ang = (Math.PI / 3) * k - Math.PI / 6;
              const vx = p.sx + Math.cos(ang) * r;
              const vy = p.sy + Math.sin(ang) * r;
              if (k === 0) ctx.moveTo(vx, vy);
              else ctx.lineTo(vx, vy);
            }
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = isSelected || isHovered ? '#ffffff' : colors.rim;
            ctx.lineWidth = isSelected || isHovered ? 2.2 : 1;
            ctx.stroke();
          } else {
            // 3D Sphere for Actor
            ctx.beginPath();
            ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = isSelected || isHovered ? '#ffffff' : n.flagged ? '#fb7185' : colors.rim;
            ctx.lineWidth = isSelected || isHovered ? 2.4 : n.flagged ? 1.8 : 0.9;
            ctx.stroke();
          }

          // Smart label rendering (always for selected/hovered/hubs/zoomed-in)
          const showThisLabel =
            !dimmed &&
            (isSelected ||
              isHovered ||
              isNeighbor ||
              (showLabelsRef.current && (labelledRef.current.has(n.id) || p.scale > 1.3)));

          if (showThisLabel) {
            const label = n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label;
            const fontSize = Math.round(Math.max(10, Math.min(13, 10.5 * Math.min(1.25, Math.max(0.85, p.scale)))));
            ctx.font = `${isSelected || isHovered || n.kind === 'narrative' ? '600' : '500'} ${fontSize}px var(--font-jakarta), "Noto Sans Ethiopic", system-ui, sans-serif`;
            const tw = ctx.measureText(label).width;
            const lx = p.sx;
            const ly = p.sy + p.r + fontSize + 4;

            // Soft pill backdrop for contrast across all 8 themes
            ctx.fillStyle = pal.isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(255, 255, 255, 0.84)';
            const padX = 5;
            const padY = 2;
            const rx = lx - tw / 2 - padX;
            const ry = ly - fontSize + 1 - padY;
            const rw = tw + padX * 2;
            const rh = fontSize + padY * 2 + 1;
            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, rh, 4);
            ctx.fill();

            ctx.fillStyle = isSelected || isHovered ? (pal.isDark ? '#ffffff' : '#0f172a') : pal.fg;
            ctx.textAlign = 'center';
            ctx.fillText(label, lx, ly);
          }

          ctx.restore();
        }
      }

      ctx.restore();
      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('contextmenu', onContextMenu);
    };
  }, []);

  // Selected node's connected neighbors & edges for the forensic inspector
  const selectedConnections = useMemo(() => {
    if (!selectedNode) return [];
    const list = adjacency.nodeEdges.get(selectedNode.id) ?? [];
    return list
      .map((e) => {
        const otherId = e.source === selectedNode.id ? e.target : e.source;
        const other = nodeById.get(otherId);
        return other ? { edge: e, other } : null;
      })
      .filter((x): x is { edge: GraphEdge; other: GraphNode } => x !== null)
      .sort((a, b) => b.edge.weight - a.edge.weight || b.edge.count - a.edge.count);
  }, [adjacency.nodeEdges, nodeById, selectedNode]);

  const wrapperCls = fullscreen
    ? 'fixed inset-0 z-50 flex flex-col bg-background p-3'
    : 'panel relative overflow-hidden';

  const canvasHeightCls = fullscreen
    ? 'flex-1 min-h-0'
    : compact
      ? 'h-[420px]'
      : 'h-[580px] lg:h-[640px]';

  return (
    <div className={wrapperCls}>
      {/* Top control bar */}
      <div className="relative z-30 flex flex-wrap items-center gap-2 border-b border-border bg-card/80 px-3 py-2.5 backdrop-blur-sm">
        {/* 2D / 3D Segmented Toggle */}
        <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-xs font-medium" role="group" aria-label="Graph dimension">
          <button
            type="button"
            onClick={() => toggleView('2d')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${view === '2d' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <Compass className="h-3.5 w-3.5" />
            2D
          </button>
          <button
            type="button"
            onClick={() => toggleView('3d')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition-colors ${view === '3d' ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'}`}
          >
            <Box className="h-3.5 w-3.5" />
            3D
          </button>
        </div>

        {/* Search & jump */}
        <div className="relative min-w-[170px] flex-1 sm:max-w-[230px]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setSearchOpen(true); }}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && searchMatches[0]) { e.preventDefault(); flyToNode(searchMatches[0].id); setSearchOpen(false); }
              if (e.key === 'Escape') { setSearchOpen(false); e.stopPropagation(); }
            }}
            aria-label="Find in graph"
            placeholder="Find actor, narrative, claim…"
            className="input h-8 w-full pl-8 pr-7 text-xs"
          />
          {search && (
            <button
              type="button"
              onClick={() => { setSearch(''); setSearchOpen(false); }}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {searchOpen && search.trim() && searchMatches.length === 0 && (
            <div className="absolute top-9 left-0 z-30 w-full min-w-[240px] rounded-lg border border-border bg-popover p-2.5 text-xs text-muted-foreground shadow-lg">
              Not in this graph. It shows the most connected {data.nodes.length} nodes for the current filters; try a longer window or another layer.
            </div>
          )}
          {searchOpen && searchMatches.length > 0 && (
            <ul className="absolute top-9 left-0 z-30 max-h-64 w-full min-w-[240px] overflow-y-auto rounded-lg border border-border bg-popover p-1 text-xs shadow-lg">
              {searchMatches.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => { flyToNode(m.id); setSearchOpen(false); }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  >
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: nodeColor(m).base }} />
                    <span className="min-w-0 flex-1 truncate font-medium">{m.label}</span>
                    <span className="shrink-0 text-[10px] text-muted-foreground">{m.kind}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Mode, Time Window, Stance & Action filters (full mode) */}
        {!compact && (
          <>
            <select
              aria-label="Graph layer"
              value={mode}
              onChange={(e) => {
                const next = e.target.value as GraphMode;
                setMode(next);
                void fetchGraph({ days, mode: next, stance, action });
              }}
              className="input h-8 w-auto text-xs"
            >
              <option value="all">Full Knowledge Graph</option>
              <option value="actor-narrative">Actor ↔ Narrative</option>
              <option value="coordination">Coordination Only</option>
              <option value="claims">Claims Web</option>
            </select>

            <select
              aria-label="Time window"
              value={days}
              onChange={(e) => {
                const next = Number(e.target.value);
                setDays(next);
                void fetchGraph({ days: next, mode, stance, action });
              }}
              className="input h-8 w-auto text-xs"
            >
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
              <option value={180}>Last 6 months</option>
              <option value={365}>Last year</option>
            </select>

            <select
              aria-label="Actor stance"
              value={stance}
              onChange={(e) => {
                const next = e.target.value;
                setStance(next);
                void fetchGraph({ days, mode, stance: next, action });
              }}
              className="input h-8 w-auto text-xs"
            >
              <option value="ALL">All stances</option>
              <option value="HOSTILE">Hostile</option>
              <option value="CRITICAL">Critical</option>
              <option value="NEUTRAL">Neutral</option>
              <option value="SUPPORTIVE">Supportive</option>
            </select>

            <select
              aria-label="Action filter"
              value={action}
              onChange={(e) => {
                const next = e.target.value;
                setAction(next);
                void fetchGraph({ days, mode, stance, action: next });
              }}
              className="input h-8 w-auto text-xs"
            >
              <option value="ALL">All actions</option>
              <option value="REBUT">Rebut</option>
              <option value="FLAG">Flag</option>
              <option value="AMPLIFY">Amplify</option>
            </select>
          </>
        )}

        {/* Quick visual toggles */}
        <div className="ml-auto flex items-center gap-1">
          {view === '3d' && (
            <button
              type="button"
              onClick={() => setAutoOrbit((v) => !v)}
              title={autoOrbit ? 'Pause 3D auto-orbit' : 'Enable 3D auto-orbit'}
              className={`btn h-8 px-2 text-xs ${autoOrbit ? 'border-primary/50 text-primary' : ''}`}
            >
              <Orbit className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowLabels((v) => !v)}
            title={showLabels ? 'Hide labels' : 'Show labels'}
            className={`btn h-8 px-2 text-xs ${showLabels ? 'border-primary/50 text-primary' : ''}`}
          >
            <Tag className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowParticles((v) => !v)}
            title={showParticles ? 'Hide flow pulses' : 'Show flow pulses'}
            className={`btn h-8 px-2 text-xs ${showParticles ? 'border-primary/50 text-primary' : ''}`}
          >
            <Waypoints className="h-3.5 w-3.5" />
          </button>
          <button type="button" onClick={exportPng} title="Export high-res PNG for briefs or articles" className="btn h-8 px-2 text-xs">
            <Download className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen'}
            className="btn h-8 px-2 text-xs"
          >
            {fullscreen ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Main Canvas + Floating HUD + Inspector */}
      <div className={`relative flex ${canvasHeightCls}`}>
        <div ref={containerRef} className="relative min-w-0 flex-1 overflow-hidden">
          <canvas ref={canvasRef} className="block h-full w-full touch-none select-none" />

          {/* Empty state */}
          {loading && (
            <div className="pointer-events-none absolute top-3 right-3 z-20 rounded-full border border-border/70 bg-card/90 px-2.5 py-0.5 text-[11px] text-muted-foreground backdrop-blur-sm" role="status">Updating…</div>
          )}

          {!loading && data.nodes.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
              <Share2 className="mb-2 h-8 w-8 text-muted-foreground/60" />
              <p className="text-sm font-medium">No connections match the current filters.</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                Try a longer time window, or switching to the Full Knowledge Graph layer.
              </p>
            </div>
          )}

          {/* Error banner */}
          {error && (
            <div className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-lg border border-destructive/50 bg-card/95 px-3 py-1.5 text-xs text-destructive shadow">
              <AlertTriangle className="h-3.5 w-3.5" />
              {error}
            </div>
          )}

          {compareEdge?.pairs && (
            <EvidenceCompare
              edge={compareEdge}
              left={nodeById.get(compareEdge.source)?.label ?? ''}
              right={nodeById.get(compareEdge.target)?.label ?? ''}
              onClose={() => setCompareEdgeId(null)}
            />
          )}

          {/* Highlighted cluster pill */}
          {highlightClusterId && (
            <div className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-full border border-rose-500/50 bg-card/95 px-3 py-1 text-xs shadow backdrop-blur-sm">
              <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
              <span>Highlighting coordination cluster</span>
              {onClearHighlightCluster && (
                <button type="button" onClick={onClearHighlightCluster} className="text-muted-foreground hover:text-foreground">
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Top-left compact stats HUD */}
          {!highlightClusterId && (
            <div className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap gap-1.5 text-[11px]">
              <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2.5 py-0.5 backdrop-blur-sm">
                <Users className="h-3 w-3 text-red-400" />
                <strong className="tabular-nums">{data.stats.actors}</strong> actors
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2.5 py-0.5 backdrop-blur-sm">
                <TrendingUp className="h-3 w-3 text-sky-400" />
                <strong className="tabular-nums">{data.stats.narratives}</strong> narratives
              </span>
              {data.stats.claims > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2.5 py-0.5 backdrop-blur-sm">
                  <Quote className="h-3 w-3 text-violet-400" />
                  <strong className="tabular-nums">{data.stats.claims}</strong> claims
                </span>
              )}
              {data.stats.coordinationEdges > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-rose-500 dark:text-rose-300 backdrop-blur-sm">
                  <strong className="tabular-nums">{data.stats.coordinationEdges}</strong> coord links
                </span>
              )}
            </div>
          )}

          {/* Bottom-left Legend */}
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/70 bg-card/85 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur-sm sm:flex">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-red-500" />Hostile</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" />Critical</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-slate-500" />Neutral</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />Supportive</span>
            <span className="inline-flex items-center gap-1"><svg viewBox="0 0 10 10" className="h-2.5 w-2.5 fill-sky-500" aria-hidden="true"><polygon points="5,0 10,5 5,10 0,5" /></svg>Narrative</span>
            <span className="inline-flex items-center gap-1"><svg viewBox="0 0 10 10" className="h-2.5 w-2.5 fill-violet-500" aria-hidden="true"><polygon points="9.33,2.5 9.33,7.5 5,10 0.67,7.5 0.67,2.5 5,0" /></svg>Claim</span>
            <span className="inline-flex items-center gap-1"><span className="inline-block h-0.5 w-3.5 border-t-2 border-dashed border-rose-500" />Coordinated</span>
          </div>

          {/* Bottom-right Zoom & Fit controls */}
          <div className="absolute right-3 bottom-3 z-10 flex flex-col gap-1">
            <button
              type="button"
              onClick={() => { camRef.current.zoom = Math.min(3.6, camRef.current.zoom * 1.22); }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card/90 text-foreground shadow-xs backdrop-blur-sm hover:bg-muted"
              title="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => { camRef.current.zoom = Math.max(0.28, camRef.current.zoom * 0.82); }}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card/90 text-foreground shadow-xs backdrop-blur-sm hover:bg-muted"
              title="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={fitView}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-card/90 text-foreground shadow-xs backdrop-blur-sm hover:bg-muted"
              title="Reset camera & fit view"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Interaction hint */}
          <div className="pointer-events-none absolute right-14 bottom-3 z-10 hidden rounded-md bg-card/75 px-2 py-1 text-[10px] text-muted-foreground backdrop-blur-sm md:block">
            {view === '3d' ? 'Drag to orbit · Shift+drag to pan · Drag a node to move it · Scroll to zoom · Click to inspect' : 'Drag to pan · Drag a node to move it · Scroll to zoom · Click to inspect'}
          </div>

          {/* Hover Tooltip */}
          {hoveredNode && !selectedNode && !selectedEdge && (
            <div
              className="pointer-events-none absolute z-20 max-w-[240px] rounded-lg border border-border bg-popover/95 px-3 py-2 text-xs shadow-lg backdrop-blur-md"
              style={{
                left: Math.min(hoveredNode.x + 14, (containerRef.current?.clientWidth ?? 500) - 255),
                top: Math.max(12, hoveredNode.y - 16),
              }}
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: nodeColor(hoveredNode.node).base }} />
                <span className="truncate font-semibold">{hoveredNode.node.label}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground">{hoveredNode.node.sublabel}</div>
              <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] tabular-nums">
                <span>{hoveredNode.node.metrics.items} items</span>
                <span>· {hoveredNode.node.metrics.degree} links</span>
                {hoveredNode.node.metrics.rebut > 0 && <span className="text-amber-500">· {hoveredNode.node.metrics.rebut} rebut</span>}
                {hoveredNode.node.metrics.flag > 0 && <span className="text-red-500">· {hoveredNode.node.metrics.flag} flag</span>}
              </div>
            </div>
          )}
        </div>

        {/* Right Forensic Inspector Drawer (Node or Edge) */}
        {(selectedNode || selectedEdge) && (
          <aside className="flex w-full max-w-[330px] shrink-0 flex-col border-l border-border bg-card/95 text-xs backdrop-blur-md">
            <div className="flex items-start justify-between gap-2 border-b border-border p-3">
              {selectedNode ? (
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: nodeColor(selectedNode).base }} />
                    <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">{selectedNode.kind}</span>
                    {selectedNode.stance && (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium">{selectedNode.stance.toLowerCase()}</span>
                    )}
                    {selectedNode.flagged && (
                      <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-500">flagged</span>
                    )}
                  </div>
                  <h3 className="mt-1 text-sm font-semibold leading-snug">{selectedNode.label}</h3>
                  <p className="mt-0.5 text-muted-foreground">{selectedNode.sublabel}</p>
                </div>
              ) : selectedEdge ? (
                <div className="min-w-0">
                  <span className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">Relationship</span>
                  <h3 className="mt-1 text-sm font-semibold leading-snug">{edgeLabel(selectedEdge.kind)}</h3>
                  <p className="mt-0.5 text-muted-foreground">
                    {nodeById.get(selectedEdge.source)?.label} ↔ {nodeById.get(selectedEdge.target)?.label}
                  </p>
                </div>
              ) : null}
              <button
                type="button"
                onClick={() => { setSelectedNodeId(null); setSelectedEdgeId(null); setEgoOnly(false); }}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close inspector"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-3">
              {selectedNode && (
                <>
                  {/* Quick actions */}
                  <div className="flex flex-wrap gap-1.5">
                    <Link href={selectedNode.href} className="btn btn-primary h-7 px-2.5 text-xs">
                      Open {selectedNode.kind}
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setEgoOnly((v) => !v)}
                      className={`btn h-7 px-2.5 text-xs ${egoOnly ? 'border-primary/60 text-primary' : ''}`}
                    >
                      <Focus className="h-3.5 w-3.5" />
                      {egoOnly ? 'Show full graph' : 'Isolate 1-hop'}
                    </button>
                  </div>

                  {/* Metrics */}
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    <div className="rounded-md border border-border bg-muted/40 p-1.5">
                      <div className="text-[10px] text-muted-foreground">Items</div>
                      <div className="text-sm font-semibold tabular-nums">{selectedNode.metrics.items}</div>
                    </div>
                    <div className="rounded-md border border-border bg-muted/40 p-1.5">
                      <div className="text-[10px] text-muted-foreground">Rebut</div>
                      <div className="text-sm font-semibold text-amber-500 tabular-nums">{selectedNode.metrics.rebut}</div>
                    </div>
                    <div className="rounded-md border border-border bg-muted/40 p-1.5">
                      <div className="text-[10px] text-muted-foreground">Flag</div>
                      <div className="text-sm font-semibold text-red-500 tabular-nums">{selectedNode.metrics.flag}</div>
                    </div>
                    <div className="rounded-md border border-border bg-muted/40 p-1.5">
                      <div className="text-[10px] text-muted-foreground">Links</div>
                      <div className="text-sm font-semibold tabular-nums">{selectedNode.metrics.degree}</div>
                    </div>
                  </div>

                  {/* Connected nodes */}
                  {selectedConnections.length > 0 && (
                    <div>
                      <div className="label mb-1.5">Connected ({selectedConnections.length})</div>
                      <ul className="space-y-1">
                        {selectedConnections.slice(0, 12).map(({ edge, other }) => (
                          <li key={edge.id}>
                            <button
                              type="button"
                              onClick={() => flyToNode(other.id)}
                              className="flex w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left hover:border-border hover:bg-muted/60"
                            >
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: nodeColor(other).base }} />
                              <span className="min-w-0 flex-1 truncate font-medium">{other.label}</span>
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {COORD_KINDS.has(edge.kind) ? `${edge.count} pair${edge.count === 1 ? '' : 's'}` : `${edge.count}×`}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Evidence items */}
                  {selectedNode.samples.length > 0 && (
                    <div>
                      <div className="label mb-1.5">Recent evidence</div>
                      <ul className="space-y-1.5">
                        {selectedNode.samples.map((s) => (
                          <li key={s.id} className="rounded-md border border-border/70 bg-muted/30 p-2">
                            <Link href={`/items/${s.id}`} className="line-clamp-2 font-medium hover:text-primary hover:underline">
                              {s.title}
                            </Link>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>{s.platform}{s.action ? ` · ${s.action.toLowerCase()}` : ''}</span>
                              <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                                Source <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}

              {selectedEdge && (
                <>
                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    {(COORD_KINDS.has(selectedEdge.kind)
                      ? [
                          ['Pairs', selectedEdge.count, ''],
                          ['Closest', selectedEdge.meta?.gapMinutes != null ? gapText(selectedEdge.meta.gapMinutes) : '–', ''],
                          ['Weight', selectedEdge.weight.toFixed(1), ''],
                        ]
                      : selectedEdge.kind === 'co_narrative'
                        ? [['Shared', selectedEdge.count, ''], ['', '', ''], ['', '', '']]
                        : [
                            ['Posts', selectedEdge.count, ''],
                            ['Rebut', selectedEdge.rebut, 'text-amber-500'],
                            ['Flag', selectedEdge.flag, 'text-red-500'],
                          ]
                    ).filter(([l]) => l).map(([l, v, cls]) => (
                      <div key={String(l)} className="rounded-md border border-border bg-muted/40 p-1.5">
                        <div className="text-[10px] text-muted-foreground">{l}</div>
                        <div className={`text-sm font-semibold tabular-nums ${cls}`}>{v}</div>
                      </div>
                    ))}
                  </div>
                  {selectedEdge.pairs && selectedEdge.pairs.length > 0 && (
                    <button type="button" onClick={() => setCompareEdgeId(selectedEdge.id)} className="btn btn-primary h-7 w-full justify-center px-2.5 text-xs">
                      <Columns2 className="h-3.5 w-3.5" />
                      Compare paired posts side by side
                    </button>
                  )}

                  {selectedEdge.meta && (
                    <div className="space-y-1 rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                      {selectedEdge.meta.similarity != null && (
                        <div>Highest text similarity: <strong>{(selectedEdge.meta.similarity * 100).toFixed(0)}%</strong></div>
                      )}
                      {selectedEdge.meta.gapMinutes != null && (
                        <div>Closest time gap: <strong>{gapText(selectedEdge.meta.gapMinutes)}</strong></div>
                      )}
                      {selectedEdge.meta.hashtags && selectedEdge.meta.hashtags.length > 0 && (
                        <div>Hashtags: <strong>{selectedEdge.meta.hashtags.map((h) => `#${h}`).join(' ')}</strong></div>
                      )}
                      {selectedEdge.meta.sharedNarratives && selectedEdge.meta.sharedNarratives.length > 0 && (
                        <div>
                          <div className="text-muted-foreground">Shared narratives:</div>
                          <ul className="mt-1 list-disc pl-4">
                            {selectedEdge.meta.sharedNarratives.map((t) => <li key={t}>{t}</li>)}
                          </ul>
                        </div>
                      )}
                      {selectedEdge.meta.clusterId && (
                        <div className="pt-1">
                          <a href={`/api/network/${selectedEdge.meta.clusterId}/report`} className="text-primary hover:underline">
                            Download coordination report ↓
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedEdge.samples.length > 0 && (
                    <div>
                      <div className="label mb-1.5">Linked evidence ({selectedEdge.samples.length})</div>
                      <ul className="space-y-1.5">
                        {selectedEdge.samples.map((s) => (
                          <li key={s.id} className="rounded-md border border-border/70 bg-muted/30 p-2">
                            <Link href={`/items/${s.id}`} className="line-clamp-2 font-medium hover:text-primary hover:underline">
                              {s.title}
                            </Link>
                            <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                              <span>{s.platform}{s.action ? ` · ${s.action.toLowerCase()}` : ''}</span>
                              <a href={s.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 hover:text-foreground">
                                Source <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/** "4 min", "2 h 15 min", "3 days": how far apart two posts were. */
function gapText(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) { const h = Math.floor(m / 60); const r = m % 60; return r ? `${h} h ${r} min` : `${h} h`; }
  return `${Math.round(m / 1440)} days`;
}

const PAIR_KIND: Record<string, string> = {
  near_duplicate: 'Near-identical posts',
  shared_claim: 'The same claim',
  hashtag_burst: 'The same hashtag in a burst',
};

function PostCard({ post }: { post: EvidencePost }) {
  return (
    <div className="flex min-w-0 flex-col rounded-md border border-border bg-card p-3">
      <div className="flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate font-medium text-foreground">{post.author ?? post.platform}</span>
        <span className="shrink-0 tabular-nums">{post.platform} · {new Date(post.occurredAt).toISOString().slice(0, 16).replace('T', ' ')} UTC</span>
      </div>
      <p className="mt-2 flex-1 text-xs leading-relaxed whitespace-pre-line">{post.excerpt || post.title}</p>
      <div className="mt-2 flex items-center justify-between text-[11px]">
        <Link href={`/items/${post.id}`} className="text-primary hover:underline">Open in erena</Link>
        <a href={post.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-muted-foreground hover:text-foreground">
          Original <ExternalLink className="h-3 w-3" />
        </a>
      </div>
    </div>
  );
}

/** A coordination edge's evidence: each pair of posts next to each other, closest in time first. */
function EvidenceCompare({ edge, left, right, onClose }: { edge: GraphEdge; left: string; right: string; onClose: () => void }) {
  const pairs = edge.pairs ?? [];
  return (
    <div className="absolute inset-2 z-40 flex flex-col overflow-hidden rounded-lg border border-border bg-background/97 shadow-xl backdrop-blur-sm" role="dialog" aria-label="Paired evidence">
      <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <div className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">{PAIR_KIND[edge.kind] ?? 'Paired posts'}</div>
          <h3 className="mt-0.5 truncate text-sm font-semibold">{left} ↔ {right}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {edge.count} pair{edge.count === 1 ? '' : 's'} in the evidence{pairs.length < edge.count ? `; the ${pairs.length} closest in time are shown` : ''}. Behavior only: posting alike is not proof of coordination until an editor checks it.
          </p>
        </div>
        <button type="button" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Close comparison">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {pairs.map((p: EvidencePair, i) => (
          <div key={`${p.a.id}-${p.b.id}-${i}`}>
            <div className="mb-1.5 flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
              <span>Posted <strong className="text-foreground">{gapText(p.gapMinutes)}</strong> apart</span>
              {p.similarity != null && <span><strong className="text-foreground">{Math.round(p.similarity * 100)}%</strong> similar wording</span>}
              {p.hashtag && <span>Hashtag <strong className="text-foreground">#{p.hashtag}</strong></span>}
              {p.claimId && <Link href={`/claims/${p.claimId}`} className="text-primary hover:underline">The shared claim</Link>}
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <PostCard post={p.a} />
              <PostCard post={p.b} />
            </div>
          </div>
        ))}
        {edge.meta?.clusterId && (
          <a href={`/api/network/${edge.meta.clusterId}/report`} className="inline-block text-xs text-primary hover:underline">Download the cluster's network report ↓</a>
        )}
      </div>
    </div>
  );
}
