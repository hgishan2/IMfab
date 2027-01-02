import React, { useMemo } from 'react';
import { BendLine, CutSegment, Point2D } from '../types/duct';

interface PartShapeTileProps {
  contour: Point2D[];
  holes?: Point2D[][];
  bendLines?: BendLine[];
  cutSegments?: CutSegment[];
  variant?: 'placed' | 'selected' | 'conflict' | 'removed';
  className?: string;
}

/**
 * Crisp, aspect-ratio-preserving SVG silhouette icon representing a part's actual cut shape,
 * holes, slit cuts, and optional fold lines (matching its sheet orientation when transformed).
 */
export const PartShapeTile: React.FC<PartShapeTileProps> = ({
  contour,
  holes,
  bendLines,
  cutSegments,
  variant = 'placed',
  className = 'w-full h-14',
}) => {
  const geom = useMemo(() => {
    if (!contour || contour.length < 3) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const p of contour) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    const pad = Math.max(w, h) * 0.1;
    const strokeW = Math.max(w, h) * 0.022;
    const thinStroke = Math.max(w, h) * 0.015;

    const toPoints = (pts: Point2D[]) =>
      pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    return {
      viewBox: `${(minX - pad).toFixed(1)} ${(minY - pad).toFixed(1)} ${(w + pad * 2).toFixed(1)} ${(h + pad * 2).toFixed(1)}`,
      outerPoints: toPoints(contour),
      holePoints: (holes ?? []).filter((hl) => hl.length >= 3).map(toPoints),
      strokeW,
      thinStroke,
    };
  }, [contour, holes]);

  if (!geom) {
    return (
      <div
        className={`${className} rounded bg-slate-900/80 flex items-center justify-center text-[10px] font-mono text-slate-500`}
      >
        —
      </div>
    );
  }

  const palette =
    variant === 'conflict'
      ? {
          bg: '#2a0f12',
          fill: 'rgba(239, 68, 68, 0.28)',
          stroke: '#f87171',
          holeFill: '#1a090b',
          slit: '#fca5a5',
          bend: '#fbbf24',
        }
      : variant === 'selected'
        ? {
            bg: '#0c1f38',
            fill: 'rgba(59, 130, 246, 0.32)',
            stroke: '#60a5fa',
            holeFill: '#071324',
            slit: '#22d3ee',
            bend: '#fcd34d',
          }
        : variant === 'removed'
          ? {
              bg: '#211808',
              fill: 'rgba(245, 158, 11, 0.24)',
              stroke: '#fbbf24',
              holeFill: '#140f04',
              slit: '#67e8f9',
              bend: '#fcd34d',
            }
          : {
              bg: '#0f172a',
              fill: 'rgba(56, 189, 248, 0.2)',
              stroke: '#38bdf8',
              holeFill: '#090f1d',
              slit: '#22d3ee',
              bend: '#f59e0b',
            };

  return (
    <div
      className={`${className} rounded overflow-hidden flex items-center justify-center shrink-0`}
      style={{ backgroundColor: palette.bg }}
    >
      <svg
        viewBox={geom.viewBox}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
        aria-hidden="true"
      >
        <polygon
          points={geom.outerPoints}
          fill={palette.fill}
          stroke={palette.stroke}
          strokeWidth={geom.strokeW}
          strokeLinejoin="round"
        />

        {geom.holePoints.map((hp, idx) => (
          <polygon
            key={idx}
            points={hp}
            fill={palette.holeFill}
            stroke={palette.stroke}
            strokeWidth={geom.thinStroke}
          />
        ))}

        {(bendLines ?? []).map((bl) => (
          <line
            key={bl.id}
            x1={bl.p1.x}
            y1={bl.p1.y}
            x2={bl.p2.x}
            y2={bl.p2.y}
            stroke={bl.kind === 'flange' ? '#34d399' : palette.bend}
            strokeOpacity={0.75}
            strokeWidth={geom.thinStroke}
            strokeDasharray={`${geom.strokeW * 2.4} ${geom.strokeW * 1.8}`}
          />
        ))}

        {(cutSegments ?? []).map((seg) => (
          <line
            key={seg.id}
            x1={seg.p1.x}
            y1={seg.p1.y}
            x2={seg.p2.x}
            y2={seg.p2.y}
            stroke={palette.slit}
            strokeWidth={geom.strokeW * 1.1}
            strokeLinecap="round"
          />
        ))}
      </svg>
    </div>
  );
};
