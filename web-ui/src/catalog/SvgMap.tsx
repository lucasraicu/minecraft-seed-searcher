import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import type { BiomeWitnessPoint, BorderSide, AnchorMode, Dimension } from './types';
import {
  featureLabel,
  getFeatureIcon,
  getFeatureColor,
  getStructureAbbr,
  ANCHOR_LABELS,
  BIOME_COLORS,
} from './constants';

export interface SvgMapProps {
  bounds: [number, number, number, number]; // [lox, loz, hix, hiz]
  borderSide: BorderSide;
  anchor: [number, number] | string;
  anchorMode?: AnchorMode;
  structures?: Record<string, [number, number][]>;
  biomeWitnesses?: BiomeWitnessPoint[];
  netherStructures?: Record<string, [number, number][]>;
  netherBounds?: [number, number, number, number];
  netherBiomeWitnesses?: BiomeWitnessPoint[];
  coverage?: Record<string, { status?: string; bounds?: number[]; method_id?: string } | unknown>;
  accuracyTiles?: Array<{
    tile_id: string;
    provider: string;
    bounds: number[];
    y: number;
    biome_names: Record<string, string>;
  }>;
  spawnPoint?: [number, number] | null;
  spawnDistance?: number | null;
  className?: string;
  showCoordinates?: boolean;
  compact?: boolean;
  initialDimension?: Dimension;
}

interface InspectedItem {
  id: string;
  name: string;
  icon: string;
  color: string;
  type: 'structure' | 'biome' | 'anchor' | 'spawn' | 'origin';
  x: number;
  z: number;
  y?: number | null;
  extra?: string;
  distToCenter?: number;
  distToSpawn?: number | null;
  distToOrigin?: number;
}

export function SvgMap({
  bounds,
  borderSide,
  anchor,
  anchorMode = 'recommended',
  structures = {},
  biomeWitnesses = [],
  netherStructures = {},
  netherBounds,
  netherBiomeWitnesses = [],
  coverage = {},
  accuracyTiles = [],
  spawnPoint = null,
  spawnDistance = null,
  className = '',
  showCoordinates = true,
  compact = false,
  initialDimension = 'overworld',
}: SvgMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Dimension switch state (Overworld / Nether)
  const [currentDimension, setCurrentDimension] = useState<Dimension>(initialDimension);

  // Parse anchor coordinates
  const anchorCoords: [number, number] = useMemo(() => {
    if (Array.isArray(anchor) && anchor.length === 2 && typeof anchor[0] === 'number') {
      return [anchor[0], anchor[1]];
    }
    return [0, 0];
  }, [anchor]);

  // Projected Nether anchor (scaled 1:8)
  const netherAnchorCoords: [number, number] = useMemo(() => {
    return [Math.floor(anchorCoords[0] / 8), Math.floor(anchorCoords[1] / 8)];
  }, [anchorCoords]);

  // Active active dimension parameters
  const activeAnchor: [number, number] = currentDimension === 'overworld' ? anchorCoords : netherAnchorCoords;

  const activeBounds: [number, number, number, number] = useMemo(() => {
    if (currentDimension === 'overworld') {
      return bounds;
    }
    if (netherBounds && netherBounds.length === 4) {
      return netherBounds;
    }
    const [nax, naz] = netherAnchorCoords;
    return [nax - 512, naz - 512, nax + 512, naz + 512];
  }, [currentDimension, bounds, netherBounds, netherAnchorCoords]);

  const activeBorderSide = currentDimension === 'overworld' ? borderSide : 1024;
  const activeStructures = currentDimension === 'overworld' ? structures : netherStructures;
  const activeBiomes = currentDimension === 'overworld' ? biomeWitnesses : netherBiomeWitnesses;

  // Surveyed coverage envelope (from precomputed coverage record)
  const coverageEnvelope: [number, number, number, number] | null = useMemo(() => {
    if (!coverage || typeof coverage !== 'object') return null;
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    let hasEnvelope = false;

    for (const val of Object.values(coverage)) {
      if (val && typeof val === 'object' && 'bounds' in val && Array.isArray((val as { bounds: number[] }).bounds)) {
        const b = (val as { bounds: number[] }).bounds;
        if (b.length === 4) {
          minX = Math.min(minX, b[0]);
          minZ = Math.min(minZ, b[1]);
          maxX = Math.max(maxX, b[2]);
          maxZ = Math.max(maxZ, b[3]);
          hasEnvelope = true;
        }
      }
    }
    return hasEnvelope ? [minX, minZ, maxX, maxZ] : null;
  }, [coverage]);

  // ViewBox pan & zoom state
  const [lox, loz, hix, hiz] = activeBounds;
  const initialWidth = Math.max(1, hix - lox);
  const initialHeight = Math.max(1, hiz - loz);
  const padRatio = compact ? 0.04 : 0.08;
  const initialPadX = initialWidth * padRatio;
  const initialPadZ = initialHeight * padRatio;

  const defaultViewBox = useMemo(() => ({
    x: lox - initialPadX,
    z: loz - initialPadZ,
    w: initialWidth + initialPadX * 2,
    h: initialHeight + initialPadZ * 2,
  }), [lox, loz, initialWidth, initialHeight, initialPadX, initialPadZ]);

  const [vb, setVb] = useState(defaultViewBox);
  const [prevDefaultViewBox, setPrevDefaultViewBox] = useState(defaultViewBox);

  // Synchronize viewBox when defaultViewBox changes without effect cascading renders
  if (prevDefaultViewBox !== defaultViewBox) {
    setPrevDefaultViewBox(defaultViewBox);
    setVb(defaultViewBox);
  }

  // Track container width for responsive metric scale bar
  const [containerWidth, setContainerWidth] = useState(600);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(entries => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) {
          setContainerWidth(entry.contentRect.width);
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Zoom level calculation (1.0 = fit to border)
  const zoomLevel = defaultViewBox.w / vb.w;

  // Pan interaction state
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ clientX: number; clientY: number; vbX: number; vbZ: number }>({
    clientX: 0,
    clientY: 0,
    vbX: 0,
    vbZ: 0,
  });

  // Layer toggles
  const [showBiomes, setShowBiomes] = useState(true);
  const [showStructures, setShowStructures] = useState(true);
  const [showBorder, setShowBorder] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [showDistanceRings, setShowDistanceRings] = useState(true);
  const [showCoverageHatch, setShowCoverageHatch] = useState(true);
  const [labelMode, setLabelMode] = useState<'smart' | 'all' | 'minimal'>('smart');
  const [showUndergroundStructures, setShowUndergroundStructures] = useState(true);
  const [rulerActive, setRulerActive] = useState(false);
  const [rulerStart, setRulerStart] = useState<[number, number] | null>(null);
  const [rulerCurrent, setRulerCurrent] = useState<[number, number] | null>(null);
  const [isLayersOpen, setIsLayersOpen] = useState(false);
  const cursorCoordsRef = useRef<HTMLSpanElement | null>(null);
  const cursorDistRef = useRef<HTMLDivElement | null>(null);

  // Fullscreen state
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(document.fullscreenElement === containerRef.current);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Inspect & Hover feature state
  const [inspectedFeature, setInspectedFeature] = useState<InspectedItem | null>(null);
  const [hoveredFeature, setHoveredFeature] = useState<InspectedItem | null>(null);
  const [copiedCoords, setCopiedCoords] = useState(false);

  // Fit to border handler
  const handleFitToBorder = useCallback(() => {
    setVb(defaultViewBox);
  }, [defaultViewBox]);

  // Zoom handlers
  const handleZoom = useCallback((factor: number, clientCenter?: { x: number; y: number }) => {
    setVb(prev => {
      let focusX = prev.x + prev.w / 2;
      let focusZ = prev.z + prev.h / 2;

      if (clientCenter && svgRef.current) {
        const rect = svgRef.current.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1, (clientCenter.x - rect.left) / rect.width));
        const normY = Math.max(0, Math.min(1, (clientCenter.y - rect.top) / rect.height));
        focusX = prev.x + normX * prev.w;
        focusZ = prev.z + normY * prev.h;
      }

      // Clamp zoom: minimum width 60 blocks, maximum width 4x initial width
      const nextW = Math.max(60, Math.min(defaultViewBox.w * 4, prev.w * factor));
      const nextH = Math.max(60, Math.min(defaultViewBox.h * 4, prev.h * factor));

      const ratio = nextW / prev.w;
      const nextX = focusX - (focusX - prev.x) * ratio;
      const nextZ = focusZ - (focusZ - prev.z) * ratio;

      return { x: nextX, z: nextZ, w: nextW, h: nextH };
    });
  }, [defaultViewBox.w, defaultViewBox.h]);

  // Pointer event handlers for drag panning
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (rulerActive) {
      const rect = svgRef.current?.getBoundingClientRect();
      if (rect) {
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const wx = Math.round(vb.x + (mouseX / rect.width) * vb.w);
        const wz = Math.round(vb.z + (mouseY / rect.height) * vb.h);
        if (!rulerStart) {
          setRulerStart([wx, wz]);
          setRulerCurrent([wx, wz]);
        } else {
          setRulerCurrent([wx, wz]);
        }
      }
      return;
    }
    if (compact || e.button !== 0) return;
    setIsDragging(true);
    dragStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      vbX: vb.x,
      vbZ: vb.z,
    };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (rect && rect.width > 0 && rect.height > 0) {
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const wx = Math.round(vb.x + (mouseX / rect.width) * vb.w);
      const wz = Math.round(vb.z + (mouseY / rect.height) * vb.h);
      if (cursorCoordsRef.current) {
        cursorCoordsRef.current.textContent = `X: ${wx}, Z: ${wz}`;
      }
      if (cursorDistRef.current) {
        const distC = Math.round(Math.hypot(wx - activeAnchor[0], wz - activeAnchor[1]));
        const distS = spawnPoint ? Math.round(Math.hypot(wx - spawnPoint[0], wz - spawnPoint[1])) : null;
        cursorDistRef.current.textContent = `${distC}m to Center${distS != null ? ` • ${distS}m to Spawn` : ''}`;
      }
      if (rulerActive && rulerStart) {
        setRulerCurrent([wx, wz]);
      }
    }
    if (!isDragging || !svgRef.current) return;
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const dx = e.clientX - dragStartRef.current.clientX;
    const dy = e.clientY - dragStartRef.current.clientY;

    const worldDx = (dx / rect.width) * vb.w;
    const worldDz = (dy / rect.height) * vb.h;

    setVb(prev => ({
      ...prev,
      x: dragStartRef.current.vbX - worldDx,
      z: dragStartRef.current.vbZ - worldDz,
    }));
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (isDragging) {
      setIsDragging(false);
      try {
        (e.target as Element).releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignored
      }
    }
  };

  // Wheel zoom handler
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || compact) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 0.85 : 1.18;
      handleZoom(factor, { x: e.clientX, y: e.clientY });
    };

    svgEl.addEventListener('wheel', onWheel, { passive: false });
    return () => svgEl.removeEventListener('wheel', onWheel);
  }, [compact, handleZoom]);

  // Responsive marker sizing based on world units vs current view size
  const markerRadius = Math.max(10, Math.round(vb.w / 140));
  const strokeW = Math.max(1.5, Math.round(vb.w / 600));

  // Dynamic scale bar calculation
  const scaleBarInfo = useMemo(() => {
    const targetPx = 100;
    const blocksPerPixel = vb.w / (containerWidth || 600);
    const targetBlocks = targetPx * blocksPerPixel;

    let niceBlocks = 100;
    if (targetBlocks > 1500) niceBlocks = 2000;
    else if (targetBlocks > 750) niceBlocks = 1000;
    else if (targetBlocks > 350) niceBlocks = 500;
    else if (targetBlocks > 150) niceBlocks = 200;
    else if (targetBlocks > 75) niceBlocks = 100;
    else if (targetBlocks > 30) niceBlocks = 50;
    else niceBlocks = 20;

    const barPixelWidth = Math.max(40, Math.min(200, niceBlocks / (blocksPerPixel || 1)));
    return { blocks: niceBlocks, pixelWidth: barPixelWidth };
  }, [vb.w, containerWidth]);

  // Copy coordinates helper
  const handleCopyCoords = async (item: InspectedItem) => {
    const text = `/tp @s ${item.x} ${item.y ?? '~'} ${item.z}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 2000);
    } catch {
      // Ignored
    }
  };

  // Check if border extends beyond coverage envelope
  const isBorderPartiallyUncovered = useMemo(() => {
    if (!coverageEnvelope || currentDimension !== 'overworld') return false;
    const [covX0, covZ0, covX1, covZ1] = coverageEnvelope;
    return lox < covX0 || loz < covZ0 || hix > covX1 || hiz > covZ1;
  }, [coverageEnvelope, currentDimension, lox, loz, hix, hiz]);

  // Is label visible for structure pins?
  const isLabelVisible = (isHovered: boolean, isSelected: boolean) => {
    if (isSelected || isHovered) return true;
    if (labelMode === 'all') return true;
    if (labelMode === 'minimal') return false;
    return zoomLevel >= 1.15;
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex flex-col ${
        currentDimension === 'overworld' ? 'bg-slate-950' : 'bg-[#150505]'
      } rounded-xl border ${
        currentDimension === 'overworld' ? 'border-slate-800' : 'border-rose-950'
      } overflow-hidden select-none transition-colors ${className}`}
    >
      {/* Top Header & Interactive Toolbar */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between px-3 sm:px-4 py-2 bg-slate-900/90 backdrop-blur border-b border-slate-800/80 text-xs text-slate-200 gap-2 z-20">
          {/* Dimension Toggle and Status */}
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg p-0.5 bg-slate-950 border border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setCurrentDimension('overworld');
                  setInspectedFeature(null);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  currentDimension === 'overworld'
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                aria-pressed={currentDimension === 'overworld'}
              >
                <span>🌍</span>
                <span>Overworld</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentDimension('nether');
                  setInspectedFeature(null);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 ${
                  currentDimension === 'nether'
                    ? 'bg-rose-600 text-white shadow-sm'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                aria-pressed={currentDimension === 'nether'}
              >
                <span>🔥</span>
                <span>Nether</span>
              </button>
            </div>

            <div className="hidden sm:flex items-center text-slate-400 text-[11px] gap-2 ml-1">
              <span className="font-mono text-slate-300 font-semibold">{activeBorderSide}m</span>
              <span>border</span>
              {currentDimension === 'overworld' && isBorderPartiallyUncovered && (
                <span className="px-1.5 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-700/60 text-[10px] flex items-center gap-1">
                  <span>⚠️</span>
                  <span>Uncovered area visual hatch</span>
                </span>
              )}
            </div>
          </div>

          {/* Controls: Coordinates + Layers Menu + Zoom Actions */}
          <div className="flex items-center gap-2">
            {showCoordinates && (
              <span className="hidden md:inline font-mono text-[11px] text-slate-400 bg-slate-950/60 px-2 py-1 rounded border border-slate-800">
                X: [{lox}, {hix}) &bull; Z: [{loz}, {hiz})
              </span>
            )}

            {/* Measure Tool Button */}
            {!compact && (
              <button
                type="button"
                onClick={() => {
                  setRulerActive(!rulerActive);
                  setRulerStart(null);
                  setRulerCurrent(null);
                }}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  rulerActive
                    ? 'bg-amber-950/80 text-amber-300 border-amber-500'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                }`}
                title="Measure distance between two points"
              >
                <span>📏</span>
                <span>{rulerActive ? (rulerStart ? 'Click Point 2' : 'Click Point 1') : 'Measure'}</span>
              </button>
            )}

            {/* Layers Dropdown Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsLayersOpen(!isLayersOpen)}
                className={`px-2.5 py-1 rounded-md border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                  isLayersOpen
                    ? 'bg-slate-800 text-emerald-400 border-emerald-500/50'
                    : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'
                }`}
                title="Map Layers & Display Filters"
              >
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                </svg>
                <span>Layers</span>
                <span className="text-[10px] text-slate-500">▼</span>
              </button>

              {isLayersOpen && (
                <div
                  className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-lg shadow-2xl p-2.5 text-xs text-slate-200 z-50 space-y-2"
                  onClick={e => e.stopPropagation()}
                >
                  <div className="font-semibold text-emerald-400 pb-1.5 border-b border-slate-800 flex justify-between items-center">
                    <span>Display Layers</span>
                    <button
                      type="button"
                      onClick={() => setIsLayersOpen(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showBiomes}
                        onChange={e => setShowBiomes(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Biome Coverage & Samples</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showStructures}
                        onChange={e => setShowStructures(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Structure Pin Icons</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded pl-3 border-l-2 border-slate-700 ml-1">
                      <input
                        type="checkbox"
                        checked={showUndergroundStructures}
                        onChange={e => setShowUndergroundStructures(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Underground Structures</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showBorder}
                        onChange={e => setShowBorder(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>World Border Boundary</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showGrid}
                        onChange={e => setShowGrid(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Coordinate Grid & Axes</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showDistanceRings}
                        onChange={e => setShowDistanceRings(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Origin Distance Rings (500m/1km)</span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer hover:bg-slate-800/60 p-1 rounded">
                      <input
                        type="checkbox"
                        checked={showCoverageHatch}
                        onChange={e => setShowCoverageHatch(e.target.checked)}
                        className="rounded bg-slate-950 border-slate-700 text-emerald-500 focus:ring-0"
                      />
                      <span>Uncovered Area Hatching</span>
                    </label>
                  </div>

                  <div className="pt-2 border-t border-slate-800">
                    <span className="text-[11px] font-semibold text-slate-400 block mb-1">
                      Label Density
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {(['smart', 'all', 'minimal'] as const).map(mode => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setLabelMode(mode)}
                          className={`py-1 text-[10px] font-semibold rounded capitalize ${
                            labelMode === mode
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-950 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Pan & Zoom Controls Toolbar */}
            <div className="flex items-center bg-slate-950 border border-slate-800 rounded-md p-0.5">
              <button
                type="button"
                onClick={() => handleZoom(0.75)}
                className="w-7 h-7 flex items-center justify-center rounded hover:bg-slate-800 text-slate-200 text-sm font-bold"
                title="Zoom In"
                aria-label="Zoom In"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => handleZoom(1.33)}
                className="w-7 h-7 flex items-center justify-center rounded hover:bg-slate-800 text-slate-200 text-sm font-bold"
                title="Zoom Out"
                aria-label="Zoom Out"
              >
                −
              </button>
              <button
                type="button"
                onClick={handleFitToBorder}
                className="w-7 h-7 flex items-center justify-center rounded hover:bg-slate-800 text-slate-200 text-xs font-semibold"
                title="Fit to Border"
                aria-label="Fit to Border"
              >
                [ ]
              </button>
              <button
                type="button"
                onClick={toggleFullscreen}
                className="w-7 h-7 flex items-center justify-center rounded hover:bg-slate-800 text-slate-200 text-xs"
                title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                aria-label="Toggle Fullscreen"
              >
                {isFullscreen ? '⛶' : '⛶'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Interactive Map Viewport */}
      <div
        className={`relative flex-1 ${
          compact ? 'min-h-[190px] max-h-[220px]' : isFullscreen ? 'h-full min-h-[500px]' : 'min-h-[380px] max-h-[560px]'
        } flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing`}
      >
        <svg
          ref={svgRef}
          viewBox={`${vb.x} ${vb.z} ${vb.w} ${vb.h}`}
          className="w-full h-full select-none"
          preserveAspectRatio="xMidYMid meet"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          role="img"
          aria-label={`${currentDimension} geometry map showing ${activeBorderSide}x${activeBorderSide} border`}
        >
          <defs>
            {/* Coordinate Grid Pattern */}
            <pattern
              id={`grid-pattern-${currentDimension}`}
              width={activeBorderSide / 8}
              height={activeBorderSide / 8}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M ${activeBorderSide / 8} 0 L 0 0 0 ${activeBorderSide / 8}`}
                fill="none"
                stroke={currentDimension === 'overworld' ? '#1e293b' : '#3d1212'}
                strokeWidth={strokeW * 0.5}
              />
            </pattern>

            {/* Uncovered Warning Diagonal Stripe Hatch Pattern */}
            <pattern
              id="uncovered-stripes"
              width={Math.max(20, activeBorderSide / 64)}
              height={Math.max(20, activeBorderSide / 64)}
              patternTransform="rotate(45 0 0)"
              patternUnits="userSpaceOnUse"
            >
              <rect width="100%" height="100%" fill="#070a12" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={activeBorderSide / 64}
                stroke="#ef4444"
                strokeWidth={strokeW * 1.2}
                strokeOpacity="0.28"
              />
            </pattern>
          </defs>

          {/* 1. Base Canvas Void Background */}
          <rect
            x={vb.x}
            y={vb.z}
            width={vb.w}
            height={vb.h}
            fill={currentDimension === 'overworld' ? '#070a12' : '#140404'}
          />

          {/* 2. Uncovered Hatching for Border (Base layer before verified survey envelope) */}
          {showCoverageHatch && currentDimension === 'overworld' && (
            <rect
              x={lox}
              y={loz}
              width={initialWidth}
              height={initialHeight}
              fill="url(#uncovered-stripes)"
            />
          )}

          {/* 3. Surveyed Observation Envelope Fill (Clean solid floor inside verified survey) */}
          {currentDimension === 'overworld' && coverageEnvelope ? (
            (() => {
              const [covX0, covZ0, covX1, covZ1] = coverageEnvelope;
              const drawX0 = Math.max(lox, covX0);
              const drawZ0 = Math.max(loz, covZ0);
              const drawX1 = Math.min(hix, covX1);
              const drawZ1 = Math.min(hiz, covZ1);
              const drawW = Math.max(0, drawX1 - drawX0);
              const drawH = Math.max(0, drawZ1 - drawZ0);

              return (
                <>
                  <rect
                    x={drawX0}
                    y={drawZ0}
                    width={drawW}
                    height={drawH}
                    fill="#080e1b"
                  />
                  {showGrid && (
                    <rect
                      x={drawX0}
                      y={drawZ0}
                      width={drawW}
                      height={drawH}
                      fill="url(#grid-pattern-overworld)"
                    />
                  )}
                  {/* Subtle Surveyed Envelope Boundary Line */}
                  <rect
                    x={covX0}
                    y={covZ0}
                    width={covX1 - covX0}
                    height={covZ1 - covZ0}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={strokeW * 0.75}
                    strokeDasharray={`${strokeW * 3} ${strokeW * 3}`}
                    opacity={0.35}
                  />
                </>
              );
            })()
          ) : (
            // Full grid if no envelope or in Nether
            <>
              <rect
                x={lox}
                y={loz}
                width={initialWidth}
                height={initialHeight}
                fill={currentDimension === 'overworld' ? '#080e1b' : '#1b0707'}
              />
              {showGrid && (
                <rect
                  x={lox}
                  y={loz}
                  width={initialWidth}
                  height={initialHeight}
                  fill={`url(#grid-pattern-${currentDimension})`}
                />
              )}
            </>
          )}

          {/* 4. Exact Scope Accuracy Tiles (If Present in Stored Geometry) */}
          {accuracyTiles && accuracyTiles.length > 0 && accuracyTiles.map((tile, tidx) => {
            const [tx0, tz0, tx1, tz1] = tile.bounds;
            const tw = tx1 - tx0;
            const th = tz1 - tz0;
            return (
              <g key={`tile-${tile.tile_id || tidx}`}>
                <rect
                  x={tx0}
                  y={tz0}
                  width={tw}
                  height={th}
                  fill="rgba(16, 185, 129, 0.08)"
                  stroke="#10b981"
                  strokeWidth={strokeW * 0.8}
                  strokeDasharray={`${strokeW * 2} ${strokeW * 2}`}
                />
                <text
                  x={tx0 + 6}
                  y={tz0 + 14}
                  fill="#6ee7b7"
                  fontSize={Math.max(9, Math.round(vb.w / 280))}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  Tile Y={tile.y} ({tile.provider})
                </text>
              </g>
            );
          })}

          {/* 5. Origin Axes (X=0 and Z=0) */}
          {showGrid && (
            <>
              {0 >= lox && 0 <= hix && (
                <line
                  x1={0}
                  y1={loz}
                  x2={0}
                  y2={hiz}
                  stroke={currentDimension === 'overworld' ? '#334155' : '#571c1c'}
                  strokeWidth={strokeW * 0.9}
                  strokeDasharray={`${strokeW * 3} ${strokeW * 3}`}
                />
              )}
              {0 >= loz && 0 <= hiz && (
                <line
                  x1={lox}
                  y1={0}
                  x2={hix}
                  y2={0}
                  stroke={currentDimension === 'overworld' ? '#334155' : '#571c1c'}
                  strokeWidth={strokeW * 0.9}
                  strokeDasharray={`${strokeW * 3} ${strokeW * 3}`}
                />
              )}
            </>
          )}

          {/* 6. Concentric Distance Rings from World Origin */}
          {showDistanceRings && (
            <g opacity={0.4}>
              <circle
                cx={0}
                cy={0}
                r={500}
                fill="none"
                stroke="#64748b"
                strokeWidth={strokeW * 0.6}
                strokeDasharray={`${strokeW * 2} ${strokeW * 2}`}
              />
              <circle
                cx={0}
                cy={0}
                r={1000}
                fill="none"
                stroke="#64748b"
                strokeWidth={strokeW * 0.6}
                strokeDasharray={`${strokeW * 2} ${strokeW * 2}`}
              />
            </g>
          )}

          {/* 7. COLORED BIOME COVERAGE BENEATH STRUCTURES */}
          {showBiomes && (
            <g id="biome-coverage-layer">
              {activeBiomes.map((bw, idx) => {
                const cleanFeat = bw.feature.replace(/^biome\./, '');
                const baseColor = BIOME_COLORS[cleanFeat] || getFeatureColor(bw.feature);
                const patchRadius = Math.max(90, Math.round(initialWidth * 0.055));
                const isHovered = hoveredFeature?.id === `bw-${idx}`;
                const isSelected = inspectedFeature?.id === `bw-${idx}`;

                return (
                  <g key={`bio-patch-${idx}`}>
                    {/* Soft Radial Colored Coverage Patch */}
                    <circle
                      cx={bw.x}
                      cy={bw.z}
                      r={patchRadius}
                      fill={baseColor}
                      fillOpacity={isHovered || isSelected ? 0.32 : 0.18}
                      stroke={baseColor}
                      strokeWidth={strokeW * 0.5}
                      strokeOpacity={0.25}
                    />

                    {/* Biome Sample Point Node */}
                    <g
                      className="cursor-pointer"
                      onClick={e => {
                        e.stopPropagation();
                        setInspectedFeature({
                          id: `bw-${idx}`,
                          name: featureLabel(bw.feature),
                          icon: getFeatureIcon(bw.feature),
                          color: baseColor,
                          type: 'biome',
                          x: bw.x,
                          z: bw.z,
                          y: bw.y,
                          distToCenter: Math.round(Math.sqrt(bw.distance_squared)),
                          distToSpawn: spawnPoint
                            ? Math.round(Math.hypot(bw.x - spawnPoint[0], bw.z - spawnPoint[1]))
                            : null,
                          distToOrigin: Math.round(Math.hypot(bw.x, bw.z)),
                          extra: `Distance² to Anchor: ${bw.distance_squared}${
                            bw.y !== undefined ? ` • Sample Y=${bw.y}` : ''
                          }`,
                        });
                      }}
                      onMouseEnter={() =>
                        setHoveredFeature({
                          id: `bw-${idx}`,
                          name: featureLabel(bw.feature),
                          icon: getFeatureIcon(bw.feature),
                          color: baseColor,
                          type: 'biome',
                          x: bw.x,
                          z: bw.z,
                          y: bw.y,
                          distToCenter: Math.round(Math.sqrt(bw.distance_squared)),
                          extra: `Sample point at Y=${bw.y ?? '63'}`,
                        })
                      }
                      onMouseLeave={() => setHoveredFeature(null)}
                    >
                      <circle
                        cx={bw.x}
                        cy={bw.z}
                        r={markerRadius * 0.65}
                        fill={baseColor}
                        fillOpacity={0.85}
                        stroke="#0f172a"
                        strokeWidth={strokeW * 0.75}
                      />
                      <circle
                        cx={bw.x}
                        cy={bw.z}
                        r={markerRadius * 0.25}
                        fill="#ffffff"
                      />

                      {/* Attached Biome Label (Smart LoD) */}
                      {!compact && isLabelVisible(isHovered, isSelected) && (
                        <g>
                          <rect
                            x={bw.x + markerRadius * 0.8}
                            y={bw.z - markerRadius * 0.6}
                            width={featureLabel(bw.feature).length * 6 + 12}
                            height={14}
                            rx={3}
                            fill="rgba(15, 23, 42, 0.85)"
                            stroke={baseColor}
                            strokeWidth={strokeW * 0.5}
                          />
                          <text
                            x={bw.x + markerRadius * 0.8 + 6}
                            y={bw.z + 4}
                            fill="#f1f5f9"
                            fontSize={9}
                            fontFamily="system-ui"
                            fontWeight="600"
                          >
                            {featureLabel(bw.feature)}
                          </text>
                        </g>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          )}

          {/* 8. World Border Boundary Box */}
          {showBorder && (
            <g id="world-border-layer">
              <rect
                x={lox}
                y={loz}
                width={initialWidth}
                height={initialHeight}
                fill="none"
                stroke={currentDimension === 'overworld' ? '#10b981' : '#f59e0b'}
                strokeWidth={strokeW * 1.5}
                strokeDasharray={`${strokeW * 5} ${strokeW * 2.5}`}
              />
              {!compact && (
                <text
                  x={lox + 8}
                  y={loz + 16}
                  fill={currentDimension === 'overworld' ? '#34d399' : '#fbbf24'}
                  fontSize={10}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  {currentDimension.toUpperCase()} BORDER: {activeBorderSide} × {activeBorderSide}m
                </text>
              )}
            </g>
          )}

          {/* 9. Anchor / Center Marker */}
          {activeAnchor && (
            <g
              id="anchor-layer"
              className="cursor-pointer"
              onClick={e => {
                e.stopPropagation();
                setInspectedFeature({
                  id: 'anchor-pin',
                  name: `Evaluation Center (${anchorMode})`,
                  icon: '🔷',
                  color: currentDimension === 'overworld' ? '#10b981' : '#f59e0b',
                  type: 'anchor',
                  x: activeAnchor[0],
                  z: activeAnchor[1],
                  distToCenter: 0,
                  distToOrigin: Math.round(Math.hypot(activeAnchor[0], activeAnchor[1])),
                  extra: ANCHOR_LABELS[anchorMode] || 'Target layout reference point',
                });
              }}
              onMouseEnter={() =>
                setHoveredFeature({
                  id: 'anchor-pin',
                  name: `Anchor (${anchorMode})`,
                  icon: '🔷',
                  color: '#10b981',
                  type: 'anchor',
                  x: activeAnchor[0],
                  z: activeAnchor[1],
                  distToCenter: 0,
                  extra: 'Center reference',
                })
              }
              onMouseLeave={() => setHoveredFeature(null)}
            >
              {/* Pulse rings */}
              <circle
                cx={activeAnchor[0]}
                cy={activeAnchor[1]}
                r={markerRadius * 2.2}
                fill="none"
                stroke={currentDimension === 'overworld' ? '#34d399' : '#fbbf24'}
                strokeWidth={strokeW}
                opacity={0.35}
              />
              {/* Diamond Marker */}
              <polygon
                points={`
                  ${activeAnchor[0]},${activeAnchor[1] - markerRadius * 1.5}
                  ${activeAnchor[0] + markerRadius * 1.5},${activeAnchor[1]}
                  ${activeAnchor[0]},${activeAnchor[1] + markerRadius * 1.5}
                  ${activeAnchor[0] - markerRadius * 1.5},${activeAnchor[1]}
                `}
                fill={currentDimension === 'overworld' ? '#10b981' : '#f59e0b'}
                stroke="#ffffff"
                strokeWidth={strokeW * 1.2}
              />
              {!compact && (
                <text
                  x={activeAnchor[0] + markerRadius * 1.8}
                  y={activeAnchor[1] + 4}
                  fill={currentDimension === 'overworld' ? '#6ee7b7' : '#fde68a'}
                  fontSize={10}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  Anchor [{activeAnchor[0]}, {activeAnchor[1]}]
                </text>
              )}
            </g>
          )}

          {/* 10. Spawn Point Marker & Vector (Overworld) */}
          {currentDimension === 'overworld' && spawnPoint && (
            <g
              id="spawn-point-layer"
              className="cursor-pointer"
              onClick={e => {
                e.stopPropagation();
                setInspectedFeature({
                  id: 'spawn-pin',
                  name: 'World Spawn Point',
                  icon: '🧭',
                  color: '#eab308',
                  type: 'spawn',
                  x: spawnPoint[0],
                  z: spawnPoint[1],
                  distToCenter: Math.round(
                    Math.hypot(spawnPoint[0] - anchorCoords[0], spawnPoint[1] - anchorCoords[1])
                  ),
                  distToOrigin: Math.round(Math.hypot(spawnPoint[0], spawnPoint[1])),
                  extra: spawnDistance != null ? `${spawnDistance}m to Anchor` : 'Observed/estimated spawn',
                });
              }}
              onMouseEnter={() =>
                setHoveredFeature({
                  id: 'spawn-pin',
                  name: 'World Spawn',
                  icon: '🧭',
                  color: '#eab308',
                  type: 'spawn',
                  x: spawnPoint[0],
                  z: spawnPoint[1],
                  distToCenter: Math.round(
                    Math.hypot(spawnPoint[0] - anchorCoords[0], spawnPoint[1] - anchorCoords[1])
                  ),
                  extra: 'World Spawn Coordinates',
                })
              }
              onMouseLeave={() => setHoveredFeature(null)}
            >
              {/* Vector line to anchor */}
              <line
                x1={anchorCoords[0]}
                y1={anchorCoords[1]}
                x2={spawnPoint[0]}
                y2={spawnPoint[1]}
                stroke="#eab308"
                strokeWidth={strokeW * 0.9}
                strokeDasharray={`${strokeW * 2} ${strokeW * 2}`}
                opacity={0.7}
              />

              {/* Golden compass pin */}
              <circle
                cx={spawnPoint[0]}
                cy={spawnPoint[1]}
                r={markerRadius * 1.1}
                fill="#eab308"
                stroke="#ffffff"
                strokeWidth={strokeW * 1.2}
              />
              <text
                x={spawnPoint[0]}
                y={spawnPoint[1] + 3.5}
                textAnchor="middle"
                fontSize={Math.max(10, Math.round(markerRadius * 1.1))}
              >
                🧭
              </text>
              {!compact && (
                <text
                  x={spawnPoint[0] + markerRadius * 1.4}
                  y={spawnPoint[1] + 4}
                  fill="#fef08a"
                  fontSize={10}
                  fontFamily="system-ui"
                  fontWeight="bold"
                >
                  Spawn ({spawnPoint[0]}, {spawnPoint[1]})
                </text>
              )}
            </g>
          )}

          {/* 11. World Origin (0,0) Crosshair Dot */}
          {0 >= lox && 0 <= hix && 0 >= loz && 0 <= hiz && (
            <g
              id="origin-layer"
              className="cursor-pointer"
              onClick={e => {
                e.stopPropagation();
                setInspectedFeature({
                  id: 'origin-pin',
                  name: 'World Origin (0, 0)',
                  icon: '🎯',
                  color: '#38bdf8',
                  type: 'origin',
                  x: 0,
                  z: 0,
                  distToCenter: Math.round(Math.hypot(activeAnchor[0], activeAnchor[1])),
                  distToOrigin: 0,
                  extra: 'World origin coordinates (X=0, Z=0)',
                });
              }}
              onMouseEnter={() =>
                setHoveredFeature({
                  id: 'origin-pin',
                  name: 'Origin (0,0)',
                  icon: '🎯',
                  color: '#38bdf8',
                  type: 'origin',
                  x: 0,
                  z: 0,
                  distToCenter: Math.round(Math.hypot(activeAnchor[0], activeAnchor[1])),
                  extra: 'World origin center',
                })
              }
              onMouseLeave={() => setHoveredFeature(null)}
            >
              <circle
                cx={0}
                cy={0}
                r={markerRadius * 0.75}
                fill="#0f172a"
                stroke="#38bdf8"
                strokeWidth={strokeW * 1.2}
              />
              <circle cx={0} cy={0} r={markerRadius * 0.3} fill="#38bdf8" />
            </g>
          )}

          {/* 12. Dotted Vector Line to Selected Feature */}
          {inspectedFeature && (
            <line
              x1={activeAnchor[0]}
              y1={activeAnchor[1]}
              x2={inspectedFeature.x}
              y2={inspectedFeature.z}
              stroke="#38bdf8"
              strokeWidth={strokeW * 1.2}
              strokeDasharray={`${strokeW * 3} ${strokeW * 3}`}
              opacity={0.8}
            />
          )}

          {/* 13. RECOGNIZABLE STRUCTURE PIN ICONS */}
          {showStructures && (
            <g id="structure-layer">
              {Object.entries(activeStructures).flatMap(([featId, coords]) => {
                const isUnderground =
                  featId.includes('ancient_city') ||
                  featId.includes('trial_chamber') ||
                  featId.includes('stronghold') ||
                  featId.includes('mineshaft') ||
                  featId.includes('deep_dark') ||
                  featId.includes('lush_caves') ||
                  featId.includes('dripstone');
                if (!showUndergroundStructures && isUnderground) return [];
                return coords.map(([sx, sz], sidx) => {
                  const sId = `st-${featId}-${sidx}`;
                  const color = getFeatureColor(featId);
                  const icon = getFeatureIcon(featId);
                  const abbr = getStructureAbbr(featId);
                  const isHovered = hoveredFeature?.id === sId;
                  const isSelected = inspectedFeature?.id === sId;

                  const pinRad = isHovered || isSelected ? markerRadius * 1.25 : markerRadius;
                  const distToAnchor = Math.round(
                    Math.hypot(sx - activeAnchor[0], sz - activeAnchor[1])
                  );
                  const distToSpawn = spawnPoint
                    ? Math.round(Math.hypot(sx - spawnPoint[0], sz - spawnPoint[1]))
                    : null;
                  const distToOrigin = Math.round(Math.hypot(sx, sz));

                  const showPill = isLabelVisible(isHovered, isSelected);

                  return (
                    <g
                      key={sId}
                      className="cursor-pointer transition-transform"
                      onClick={e => {
                        e.stopPropagation();
                        setInspectedFeature({
                          id: sId,
                          name: featureLabel(featId),
                          icon,
                          color,
                          type: 'structure',
                          x: sx,
                          z: sz,
                          distToCenter: distToAnchor,
                          distToSpawn,
                          distToOrigin,
                          extra: `${currentDimension === 'overworld' ? 'Overworld' : 'Nether'} structure start`,
                        });
                      }}
                      onMouseEnter={() =>
                        setHoveredFeature({
                          id: sId,
                          name: featureLabel(featId),
                          icon,
                          color,
                          type: 'structure',
                          x: sx,
                          z: sz,
                          distToCenter: distToAnchor,
                          distToSpawn,
                          distToOrigin,
                          extra: 'Click for details',
                        })
                      }
                      onMouseLeave={() => setHoveredFeature(null)}
                    >
                      {/* Selection Glow Ring */}
                      {(isHovered || isSelected) && (
                        <circle
                          cx={sx}
                          cy={sz}
                          r={pinRad * 1.7}
                          fill="none"
                          stroke={isSelected ? '#38bdf8' : color}
                          strokeWidth={strokeW * 1.5}
                          opacity={0.6}
                        />
                      )}

                      {/* Main Circular Marker Pin Base */}
                      <circle
                        cx={sx}
                        cy={sz}
                        r={pinRad}
                        fill="#0f172a"
                        stroke={isHovered || isSelected ? '#ffffff' : color}
                        strokeWidth={strokeW * 1.2}
                      />

                      {/* Centered Recognizable Structure Emoji Icon */}
                      <text
                        x={sx}
                        y={sz + pinRad * 0.35}
                        textAnchor="middle"
                        fontSize={Math.max(10, Math.round(pinRad * 1.15))}
                        className="pointer-events-none select-none"
                      >
                        {icon}
                      </text>

                      {/* Smart LoD Attached Label Pill */}
                      {!compact && showPill && (
                        <g className="pointer-events-none select-none">
                          <rect
                            x={sx + pinRad + 3}
                            y={sz - pinRad * 0.75}
                            width={(isSelected ? featureLabel(featId).length * 6.5 : abbr.length * 8) + 12}
                            height={pinRad * 1.5}
                            rx={3}
                            fill="rgba(15, 23, 42, 0.94)"
                            stroke={isSelected ? '#ffffff' : color}
                            strokeWidth={strokeW * 0.75}
                          />
                          <text
                            x={sx + pinRad + 9}
                            y={sz + pinRad * 0.3}
                            fill={isSelected ? '#ffffff' : '#f8fafc'}
                            fontSize={Math.max(9, Math.round(pinRad * 0.85))}
                            fontFamily="monospace"
                            fontWeight="bold"
                          >
                            {isSelected ? featureLabel(featId) : abbr}
                          </text>
                        </g>
                      )}
                    </g>
                  );
                });
              })}
            </g>
          )}

          {/* RULER / DISTANCE MEASUREMENT OVERLAY */}
          {rulerActive && rulerStart && rulerCurrent && (
            <g id="ruler-measurement-layer">
              <line
                x1={rulerStart[0]}
                y1={rulerStart[1]}
                x2={rulerCurrent[0]}
                y2={rulerCurrent[1]}
                stroke="#f59e0b"
                strokeWidth={Math.max(2, strokeW * 2)}
                strokeDasharray={`${strokeW * 3} ${strokeW * 2}`}
              />
              <circle cx={rulerStart[0]} cy={rulerStart[1]} r={Math.max(4, markerRadius * 0.8)} fill="#f59e0b" stroke="#000" strokeWidth="1" />
              <circle cx={rulerCurrent[0]} cy={rulerCurrent[1]} r={Math.max(4, markerRadius * 0.8)} fill="#f59e0b" stroke="#000" strokeWidth="1" />
              <rect
                x={(rulerStart[0] + rulerCurrent[0]) / 2 - 80}
                y={(rulerStart[1] + rulerCurrent[1]) / 2 - 20}
                width={160}
                height={22}
                rx={4}
                fill="rgba(15, 23, 42, 0.9)"
                stroke="#f59e0b"
                strokeWidth="1"
              />
              <text
                x={(rulerStart[0] + rulerCurrent[0]) / 2}
                y={(rulerStart[1] + rulerCurrent[1]) / 2 - 5}
                fill="#fbbf24"
                fontSize={11}
                fontFamily="monospace"
                fontWeight="bold"
                textAnchor="middle"
              >
                {Math.round(Math.hypot(rulerCurrent[0] - rulerStart[0], rulerCurrent[1] - rulerStart[1]))}m (ΔX:{Math.abs(rulerCurrent[0] - rulerStart[0])}, ΔZ:{Math.abs(rulerCurrent[1] - rulerStart[1])})
              </text>
            </g>
          )}
        </svg>

        {/* Live Cursor Coordinate HUD Box */}
        {!compact && (
          <div className="absolute bottom-3 left-3 pointer-events-none bg-slate-950/90 backdrop-blur-md border border-slate-800 rounded-lg px-2.5 py-1.5 text-[11px] font-mono z-20 flex flex-col gap-0.5 shadow-lg">
            <div className="flex items-center gap-2 text-emerald-400 font-semibold">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
              <span ref={cursorCoordsRef}>X: {activeAnchor[0]}, Z: {activeAnchor[1]}</span>
            </div>
            <div ref={cursorDistRef} className="text-[10px] text-slate-400">
              0m to Center{spawnDistance != null ? ` • ${spawnDistance}m to Spawn` : ''}
            </div>
          </div>
        )}

        {/* Floating Feature Inspector Card (When Icon is Clicked) */}
        {!compact && inspectedFeature && (
          <div className="absolute top-3 right-3 w-72 bg-slate-900/95 backdrop-blur-md border border-slate-700/80 shadow-2xl rounded-xl p-3.5 text-xs text-slate-200 z-30 space-y-2 animate-in fade-in duration-150">
            <div className="flex items-start justify-between gap-1 pb-2 border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xl shrink-0">{inspectedFeature.icon}</span>
                <div className="min-w-0">
                  <h4 className="font-bold text-slate-100 truncate text-sm" title={inspectedFeature.name}>
                    {inspectedFeature.name}
                  </h4>
                  <span
                    className="text-[10px] uppercase font-semibold tracking-wider block"
                    style={{ color: inspectedFeature.color }}
                  >
                    {inspectedFeature.type} &bull; {currentDimension}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedFeature(null)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800"
                aria-label="Close feature details"
              >
                ✕
              </button>
            </div>

            {/* Coordinates Grid */}
            <div className="grid grid-cols-2 gap-2 bg-slate-950/80 p-2 rounded-lg border border-slate-800/80 font-mono text-xs">
              <div>
                <span className="text-slate-500 text-[10px] block">Block X</span>
                <span className="text-emerald-400 font-bold">{inspectedFeature.x}</span>
              </div>
              <div>
                <span className="text-slate-500 text-[10px] block">Block Z</span>
                <span className="text-emerald-400 font-bold">{inspectedFeature.z}</span>
              </div>
              {inspectedFeature.y !== undefined && inspectedFeature.y !== null && (
                <div className="col-span-2 pt-1 border-t border-slate-800/60">
                  <span className="text-slate-500 text-[10px] block">Elevation (Y)</span>
                  <span className="text-cyan-400 font-bold">{inspectedFeature.y}</span>
                </div>
              )}
            </div>

            {/* Distances Breakdown */}
            <div className="space-y-1 text-[11px] text-slate-300">
              {inspectedFeature.distToCenter !== undefined && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Distance to Center:</span>
                  <span className="font-semibold text-slate-100 font-mono">
                    {inspectedFeature.distToCenter}m
                  </span>
                </div>
              )}
              {inspectedFeature.distToSpawn != null && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Distance to Spawn:</span>
                  <span className="font-semibold text-amber-300 font-mono">
                    {inspectedFeature.distToSpawn}m
                  </span>
                </div>
              )}
              {inspectedFeature.distToOrigin !== undefined && (
                <div className="flex justify-between">
                  <span className="text-slate-400">Distance to Origin (0,0):</span>
                  <span className="font-semibold text-slate-400 font-mono">
                    {inspectedFeature.distToOrigin}m
                  </span>
                </div>
              )}
            </div>

            {inspectedFeature.extra && (
              <div className="text-[11px] text-slate-400 italic pt-1 border-t border-slate-800">
                {inspectedFeature.extra}
              </div>
            )}

            {/* Action Buttons */}
            <div className="pt-2 border-t border-slate-800 flex gap-2">
              <button
                type="button"
                onClick={() => handleCopyCoords(inspectedFeature)}
                className="flex-1 py-1 px-2 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-colors"
              >
                {copiedCoords ? '✓ Copied /tp cmd' : 'Copy /tp coords'}
              </button>
            </div>
          </div>
        )}

        {/* Hover Floating Tooltip */}
        {!compact && !inspectedFeature && hoveredFeature && (
          <div className="absolute top-3 right-3 pointer-events-none bg-slate-900/95 backdrop-blur-md border border-slate-700 shadow-xl rounded-lg px-3 py-2 text-xs z-20">
            <div className="font-semibold flex items-center gap-1.5" style={{ color: hoveredFeature.color }}>
              <span>{hoveredFeature.icon}</span>
              <span>{hoveredFeature.name}</span>
            </div>
            <div className="font-mono text-slate-200 text-[11px] mt-0.5">
              X: {hoveredFeature.x}, Z: {hoveredFeature.z}
              {hoveredFeature.y !== undefined ? `, Y: ${hoveredFeature.y}` : ''}
            </div>
            {hoveredFeature.distToCenter !== undefined && (
              <div className="text-[10px] text-slate-400 mt-0.5">
                {hoveredFeature.distToCenter}m to Center
                {hoveredFeature.distToSpawn != null ? ` • ${hoveredFeature.distToSpawn}m to Spawn` : ''}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Status & Metric Scale Bar Footer */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between px-3 py-2 bg-slate-900/80 border-t border-slate-800 text-[11px] text-slate-400 gap-2">
          {/* Left: Dynamic Metric Scale Bar */}
          <div className="flex items-center gap-2">
            <div className="flex flex-col">
              <div
                className="h-1.5 bg-slate-200 border-x border-t border-white"
                style={{ width: `${scaleBarInfo.pixelWidth}px` }}
              />
              <span className="font-mono text-[10px] text-slate-300 mt-0.5">
                {scaleBarInfo.blocks} blocks
              </span>
            </div>

            <span className="text-slate-600">|</span>

            {/* Dimension details */}
            <span className="text-[11px]">
              {currentDimension === 'overworld' ? 'Overworld' : 'Nether (1:8)'}
            </span>
          </div>

          {/* Center: Essential Legend Chips */}
          <div className="hidden sm:flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 bg-emerald-500 rotate-45 border border-white inline-block"></span>
              <span>Anchor</span>
            </div>

            {currentDimension === 'overworld' && spawnPoint && (
              <div className="flex items-center gap-1">
                <span>🧭</span>
                <span>Spawn</span>
              </div>
            )}

            <div className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full border border-emerald-400 border-dashed inline-block"></span>
              <span>Border</span>
            </div>

            {currentDimension === 'overworld' && isBorderPartiallyUncovered && (
              <div className="flex items-center gap-1 text-amber-300">
                <span className="w-3 h-2.5 bg-rose-500/30 border border-rose-500 inline-block"></span>
                <span>Uncovered Survey</span>
              </div>
            )}
          </div>

          {/* Right: Quick Zoom Reset & Compass */}
          <div className="flex items-center gap-2 font-mono text-[10px]">
            <span>Zoom: {zoomLevel.toFixed(2)}x</span>
            <span className="text-slate-500">&bull;</span>
            <div className="flex items-center gap-1 text-slate-300">
              <span className="text-rose-400 font-bold">N</span>
              <span>▲</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
