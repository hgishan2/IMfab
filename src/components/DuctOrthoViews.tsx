import React from 'react';
import { DuctItem, FabricationSettings } from '../types/duct';
import { normalizeFittingType } from '../lib/constants';
import { scaleCustomPartGeometry } from '../lib/customLibrary';

interface DuctOrthoViewsProps {
  item: DuctItem;
  settings: FabricationSettings;
  view: 'top' | 'front' | 'side';
  showSeams: boolean;
}

const VB_W = 360;
const VB_H = 220;
const PAD_L = 52;
const PAD_R = 46;
const PAD_T = 34;
const PAD_B = 42;
const DRAW_W = VB_W - PAD_L - PAD_R;
const DRAW_H = VB_H - PAD_T - PAD_B;

const VIEW_TITLES: Record<'top' | 'front' | 'side', string> = {
  top: 'TOP / PLAN',
  front: 'FRONT / END',
  side: 'SIDE / ELEVATION',
};

interface DimHProps {
  x1: number;
  x2: number;
  yAnchor: number;
  yDim: number;
  label: string;
}

const DimH: React.FC<DimHProps> = ({ x1, x2, yAnchor, yDim, label }) => {
  const minX = Math.min(x1, x2);
  const maxX = Math.max(x1, x2);
  if (maxX - minX < 8) return null;
  const midX = (minX + maxX) / 2;
  const dir = yDim > yAnchor ? 1 : -1;
  return (
    <g className="pointer-events-none">
      <line x1={x1} y1={yAnchor} x2={x1} y2={yDim + dir * 4} stroke="#64748b" strokeWidth={0.8} />
      <line x1={x2} y1={yAnchor} x2={x2} y2={yDim + dir * 4} stroke="#64748b" strokeWidth={0.8} />
      <line
        x1={minX}
        y1={yDim}
        x2={maxX}
        y2={yDim}
        stroke="#1d4ed8"
        strokeWidth={1}
        markerStart="url(#camduct-arrow-start)"
        markerEnd="url(#camduct-arrow-end)"
      />
      <rect
        x={midX - label.length * 3.2 - 4}
        y={yDim - 7}
        width={label.length * 6.4 + 8}
        height={13}
        rx={2}
        fill="#eaf0f7"
        fillOpacity={0.92}
      />
      <text
        x={midX}
        y={yDim + 0.5}
        textAnchor="middle"
        dominantBaseline="middle"
        fill="#1e3a8a"
        fontSize={9.5}
        fontFamily="JetBrains Mono"
        fontWeight="600"
      >
        {label}
      </text>
    </g>
  );
};

interface DimVProps {
  y1: number;
  y2: number;
  xAnchor: number;
  xDim: number;
  label: string;
}

const DimV: React.FC<DimVProps> = ({ y1, y2, xAnchor, xDim, label }) => {
  const minY = Math.min(y1, y2);
  const maxY = Math.max(y1, y2);
  if (maxY - minY < 8) return null;
  const midY = (minY + maxY) / 2;
  const dir = xDim > xAnchor ? 1 : -1;
  return (
    <g className="pointer-events-none">
      <line x1={xAnchor} y1={y1} x2={xDim + dir * 4} y2={y1} stroke="#64748b" strokeWidth={0.8} />
      <line x1={xAnchor} y1={y2} x2={xDim + dir * 4} y2={y2} stroke="#64748b" strokeWidth={0.8} />
      <line
        x1={xDim}
        y1={minY}
        x2={xDim}
        y2={maxY}
        stroke="#1d4ed8"
        strokeWidth={1}
        markerStart="url(#camduct-arrow-start)"
        markerEnd="url(#camduct-arrow-end)"
      />
      <rect
        x={xDim - label.length * 3.1 - 3}
        y={midY - 7}
        width={label.length * 6.2 + 6}
        height={13}
        rx={2}
        fill="#eaf0f7"
        fillOpacity={0.92}
      />
      <text
        x={xDim}
        y={midY + 0.5}
        textAnchor="middle"
        dominantBaseline="middle"
        fill="#1e3a8a"
        fontSize={9.5}
        fontFamily="JetBrains Mono"
        fontWeight="600"
      >
        {label}
      </text>
    </g>
  );
};

export const DuctOrthoViews: React.FC<DuctOrthoViewsProps> = ({
  item,
  settings,
  view,
  showSeams,
}) => {
  const ft = normalizeFittingType(item.fittingType);
  const W1 = Math.max(50, item.width1 || 400);
  const D1 = Math.max(50, item.depth1 || 300);
  const W2 = Math.max(50, item.width2 || W1);
  const D2 = Math.max(50, item.depth2 || D1);
  const LR = Math.max(25, item.lengthOrRadius || 400);
  const angleDeg = Math.min(135, Math.max(5, item.angle || 90));
  const hasFlange = showSeams && !item.flangeType.toLowerCase().includes('raw');

  const fillSteel = 'rgba(96, 165, 250, 0.25)';
  const strokeSteel = '#1e3a8a';
  const strokeFlange = '#0284c7';
  const strokeDash = '#2563eb';
  const strokeCenter = '#64748b';

  const fitBox = (worldW: number, worldH: number) => {
    const safeW = Math.max(10, worldW);
    const safeH = Math.max(10, worldH);
    const scale = Math.min(DRAW_W / safeW, DRAW_H / safeH);
    const pw = safeW * scale;
    const ph = safeH * scale;
    const ox = PAD_L + (DRAW_W - pw) / 2;
    const oy = PAD_T + (DRAW_H - ph) / 2;
    return { scale, ox, oy, pw, ph };
  };

  const renderProjection = () => {
    // 1. Custom DXF Part
    if (ft === 'Custom DXF') {
      if (view === 'top' && item.customData && item.customData.outerContour.length >= 3) {
        const scaled = scaleCustomPartGeometry(item.customData, W1, D1);
        const { scale, ox, oy, pw, ph } = fitBox(scaled.bboxWidth, scaled.bboxHeight);
        const polyPts = scaled.outerContour
          .map((p) => `${ox + p.x * scale},${oy + p.y * scale}`)
          .join(' ');
        return (
          <>
            <polygon points={polyPts} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            {showSeams &&
              scaled.bendLines.map((bl) => (
                <line
                  key={bl.id}
                  x1={ox + bl.p1.x * scale}
                  y1={oy + bl.p1.y * scale}
                  x2={ox + bl.p2.x * scale}
                  y2={oy + bl.p2.y * scale}
                  stroke={bl.kind === 'bend' ? '#d97706' : strokeFlange}
                  strokeWidth={1.1}
                  strokeDasharray="4 3"
                />
              ))}
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${Math.round(W1)}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${Math.round(D1)}`} />
          </>
        );
      }

      const spanX = view === 'front' ? W1 : view === 'side' ? D1 : W1;
      const spanY = view === 'top' ? D1 : LR;
      const { ox, oy, pw, ph } = fitBox(spanX, spanY);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={ox} y1={oy + ph / 2} x2={ox + pw} y2={oy + ph / 2} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${Math.round(spanX)}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${Math.round(spanY)}`} />
        </>
      );
    }

    // 2. Straight Duct
    if (ft === 'Straight Duct') {
      const len = Math.min(LR, settings.maxDuctLengthMm * 2);
      const sx = view === 'front' ? W1 : len;
      const sy = view === 'top' ? W1 : D1;
      const { ox, oy, pw, ph } = fitBox(sx, sy);
      const fl = hasFlange ? 5 : 0;

      if (view === 'front') {
        const rim = Math.max(4, Math.min(9, Math.min(pw, ph) * 0.08));
        return (
          <>
            {hasFlange && (
              <rect
                x={ox - rim}
                y={oy - rim}
                width={pw + rim * 2}
                height={ph + rim * 2}
                fill="rgba(59, 130, 246, 0.14)"
                stroke={strokeFlange}
                strokeWidth={1.1}
              />
            )}
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <line x1={ox} y1={oy} x2={ox + 10} y2={oy + 10} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="3 2" />
            <line x1={ox + pw} y1={oy} x2={ox + pw - 10} y2={oy + 10} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="3 2" />
            <line x1={ox} y1={oy + ph} x2={ox + 10} y2={oy + ph - 10} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="3 2" />
            <line x1={ox + pw} y1={oy + ph} x2={ox + pw - 10} y2={oy + ph - 10} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="3 2" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 20} label={`W ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 24} label={`D ${D1}`} />
          </>
        );
      }

      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          {fl > 0 && (
            <>
              <line x1={ox + fl} y1={oy - 3} x2={ox + fl} y2={oy + ph + 3} stroke={strokeFlange} strokeWidth={1.3} />
              <line x1={ox + pw - fl} y1={oy - 3} x2={ox + pw - fl} y2={oy + ph + 3} stroke={strokeFlange} strokeWidth={1.3} />
            </>
          )}
          {showSeams && (
            <line x1={ox} y1={oy + 4} x2={ox + pw} y2={oy + 4} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="5 3" />
          )}
          <line x1={ox} y1={oy + ph / 2} x2={ox + pw} y2={oy + ph / 2} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${view === 'top' ? `W ${W1}` : `D ${D1}`}`} />
        </>
      );
    }

    // 3. Radius Elbow
    if (ft === 'Radius Elbow' || ft === 'Radius Elbow 90°') {
      const R = Math.max(50, LR);
      const theta = (angleDeg * Math.PI) / 180;
      const steps = 22;
      if (view === 'top') {
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = t * theta;
          const w = W1 + (W2 - W1) * t;
          pts.push({ x: (R + w) * Math.cos(a), y: (R + w) * Math.sin(a) });
        }
        for (let i = steps; i >= 0; i--) {
          const t = i / steps;
          const a = t * theta;
          pts.push({ x: R * Math.cos(a), y: R * Math.sin(a) });
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach((p) => {
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        });
        const { scale, ox, oy, ph } = fitBox(maxX - minX, maxY - minY);
        const mx = (x: number) => ox + (x - minX) * scale;
        const my = (y: number) => oy + (maxY - y) * scale; // flip Y up for standard elbow view
        const polyStr = pts.map((p) => `${mx(p.x)},${my(p.y)}`).join(' ');
        const midPts: string[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const a = t * theta;
          const rM = R + (W1 + (W2 - W1) * t) * 0.5;
          midPts.push(`${mx(rM * Math.cos(a))},${my(rM * Math.sin(a))}`);
        }

        return (
          <>
            <polygon points={polyStr} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <polyline points={midPts.join(' ')} fill="none" stroke={strokeCenter} strokeWidth={0.9} strokeDasharray="6 3 2 3" />
            <DimH x1={mx(R)} x2={mx(R + W1)} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1}`} />
            <DimH x1={mx(0)} x2={mx(R)} yAnchor={oy + ph - 6} yDim={oy + ph + 6} label={`R${R}`} />
            <text x={ox + 4} y={oy + 12} fill="#1e3a8a" fontSize={9.5} fontFamily="JetBrains Mono" fontWeight="600">
              {angleDeg}° · W2 {W2}
            </text>
          </>
        );
      }

      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1, D1);
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }

      const span = R + Math.max(W1, W2);
      const { ox, oy, pw, ph } = fitBox(span, D1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={ox + pw * 0.35} y1={oy} x2={ox + pw * 0.35} y2={oy + ph} stroke={strokeDash} strokeWidth={1} strokeDasharray="4 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`R+W ${Math.round(span)}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D ${D1}`} />
        </>
      );
    }

    // 4. Square Elbow
    if (ft === 'Square Elbow') {
      const C = Math.max(40, LR);
      if (view === 'top') {
        const totX = C + W2;
        const totY = C + W1;
        const { scale, ox, oy, pw, ph } = fitBox(totX, totY);
        const mx = (x: number) => ox + x * scale;
        const my = (y: number) => oy + (totY - y) * scale;
        const pts = [
          [0, 0], [totX, 0], [totX, totY], [C, totY], [C, W1], [0, W1],
        ].map(([x, y]) => `${mx(x)},${my(y)}`).join(' ');
        return (
          <>
            <polygon points={polyStrSafe(pts)} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <line x1={mx(C)} y1={my(W1)} x2={mx(totX)} y2={my(0)} stroke="#d97706" strokeWidth={1.2} strokeDasharray="5 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`C+W2 ${totX}`} />
            <DimV y1={my(W1)} y2={my(0)} xAnchor={ox} xDim={ox - 20} label={`W1 ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 24} label={`${totY}`} />
          </>
        );
      }
      const sx = view === 'front' ? W1 : C + W2;
      const { ox, oy, pw, ph } = fitBox(sx, D1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${sx}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D ${D1}`} />
        </>
      );
    }

    // 5. Square-to-Round
    if (ft === 'Square-to-Round') {
      if (view === 'front') {
        const { scale, ox, oy, pw, ph } = fitBox(W1, D1);
        const rPx = Math.min(pw, ph, W2 * scale) * 0.5;
        const cx = ox + pw / 2;
        const cy = oy + ph / 2;
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <circle cx={cx} cy={cy} r={rPx} fill="rgba(2, 132, 199, 0.18)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={ox} y1={oy} x2={cx - rPx * 0.707} y2={cy - rPx * 0.707} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox + pw} y1={oy} x2={cx + rPx * 0.707} y2={cy - rPx * 0.707} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox} y1={oy + ph} x2={cx - rPx * 0.707} y2={cy + rPx * 0.707} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox + pw} y1={oy + ph} x2={cx + rPx * 0.707} y2={cy + rPx * 0.707} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1} · Ø${W2}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }

      const endSpan = view === 'top' ? W1 : D1;
      const maxSpan = Math.max(endSpan, W2);
      const { scale, ox, oy, pw, ph } = fitBox(LR, maxSpan);
      const cy = oy + ph / 2;
      const h1 = (endSpan * scale) / 2;
      const h2 = (W2 * scale) / 2;
      const neckW = Math.max(6, pw * 0.08);
      const bodyEnd = ox + pw - neckW;
      const polyPts = `${ox},${cy - h1} ${bodyEnd},${cy - h2} ${ox + pw},${cy - h2} ${ox + pw},${cy + h2} ${bodyEnd},${cy + h2} ${ox},${cy + h1}`;
      return (
        <>
          <polygon points={polyPts} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={bodyEnd} y1={cy - h2} x2={bodyEnd} y2={cy + h2} stroke={strokeFlange} strokeWidth={1.2} />
          <line x1={ox} y1={cy} x2={ox + pw} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={cy + Math.max(h1, h2)} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={cy - h1} y2={cy + h1} xAnchor={ox} xDim={ox - 20} label={`${endSpan}`} />
          <DimV y1={cy - h2} y2={cy + h2} xAnchor={ox + pw} xDim={ox + pw + 20} label={`Ø${W2}`} />
        </>
      );
    }

    // 6. Concentric / Eccentric Reducer
    if (ft === 'Concentric Reducer' || ft === 'Eccentric Reducer') {
      const isEcc = ft === 'Eccentric Reducer';
      if (view === 'front') {
        const { scale, ox, oy, pw, ph } = fitBox(Math.max(W1, W2), Math.max(D1, D2));
        const w1p = W1 * scale, d1p = D1 * scale;
        const w2p = W2 * scale, d2p = D2 * scale;
        const x1 = ox + (pw - w1p) / 2, y1 = oy + (ph - d1p) / 2;
        const x2 = isEcc ? x1 : ox + (pw - w2p) / 2;
        const y2 = isEcc ? y1 + d1p - d2p : oy + (ph - d2p) / 2;
        return (
          <>
            <rect x={x1} y={y1} width={w1p} height={d1p} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <rect x={x2} y={y2} width={w2p} height={d2p} fill="rgba(2, 132, 199, 0.18)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1 + w1p} y1={y1} x2={x2 + w2p} y2={y2} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1} y1={y1 + d1p} x2={x2} y2={y2 + d2p} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1 + w1p} y1={y1 + d1p} x2={x2 + w2p} y2={y2 + d2p} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <DimH x1={x1} x2={x1 + w1p} yAnchor={y1 + d1p} yDim={oy + ph + 18} label={`W1 ${W1} → W2 ${W2}`} />
            <DimV y1={y1} y2={y1 + d1p} xAnchor={x1 + w1p} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }

      const s1 = view === 'top' ? W1 : D1;
      const s2 = view === 'top' ? W2 : D2;
      const maxS = Math.max(s1, s2);
      const { scale, ox, oy, pw, ph } = fitBox(LR, maxS);
      const cy = oy + ph / 2;
      const h1 = s1 * scale;
      const h2 = s2 * scale;
      const yTop1 = isEcc ? oy + ph - h1 : cy - h1 / 2;
      const yTop2 = isEcc ? oy + ph - h2 : cy - h2 / 2;
      const yBot1 = yTop1 + h1;
      const yBot2 = yTop2 + h2;
      return (
        <>
          <polygon
            points={`${ox},${yTop1} ${ox + pw},${yTop2} ${ox + pw},${yBot2} ${ox},${yBot1}`}
            fill={fillSteel}
            stroke={strokeSteel}
            strokeWidth={1.6}
          />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={yTop1} y2={yBot1} xAnchor={ox} xDim={ox - 20} label={`${s1}`} />
          <DimV y1={yTop2} y2={yBot2} xAnchor={ox + pw} xDim={ox + pw + 20} label={`${s2}`} />
        </>
      );
    }

    // 7. Offset (Horizontal / Vertical)
    if (ft === 'Offset') {
      const isVert = item.offsetDirection === 'vertical';
      const alphaRad = (Math.min(60, Math.max(5, angleDeg)) * Math.PI) / 180;
      const shift = Math.round(LR * Math.tan(alphaRad));
      const inCurveView = (view === 'top' && !isVert) || (view === 'side' && isVert);
      const s1 = view === 'top' ? W1 : D1;
      const s2 = view === 'top' ? W2 : D2;

      if (inCurveView) {
        const col = Math.max(40, settings.fittingDefaults.straightCollarMm);
        const totL = col * 2 + LR;
        const totS = Math.max(s1, s2) + shift;
        const { scale, ox, oy, pw, ph } = fitBox(totL, totS);
        const mx = (x: number) => ox + x * scale;
        const my = (y: number) => oy + (totS - y) * scale;
        const pts = [
          [0, 0], [col, 0], [col + LR, shift], [totL, shift],
          [totL, shift + s2], [col + LR, shift + s2], [col, s1], [0, s1],
        ].map(([x, y]) => `${mx(x)},${my(y)}`).join(' ');
        return (
          <>
            <polygon points={pts} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <line x1={mx(col)} y1={my(0)} x2={mx(col)} y2={my(s1)} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={mx(col + LR)} y1={my(shift)} x2={mx(col + LR)} y2={my(shift + s2)} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR} · ${angleDeg}°`} />
            <DimV y1={my(shift)} y2={my(0)} xAnchor={ox + pw} xDim={ox + pw + 24} label={`Off ${shift}`} />
          </>
        );
      }

      if (view === 'front') {
        const totW = isVert ? Math.max(W1, W2) : Math.max(W1, shift + W2);
        const totD = isVert ? Math.max(D1, shift + D2) : Math.max(D1, D2);
        const { scale, ox, oy, pw, ph } = fitBox(totW, totD);
        const w1p = W1 * scale, d1p = D1 * scale;
        const w2p = W2 * scale, d2p = D2 * scale;
        const offX = isVert ? 0 : shift * scale;
        const offY = isVert ? shift * scale : 0;
        return (
          <>
            <rect x={ox} y={oy + ph - d1p} width={w1p} height={d1p} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <rect x={ox + offX} y={oy + ph - d2p - offY} width={w2p} height={d2p} fill="rgba(2, 132, 199, 0.2)" stroke={strokeFlange} strokeWidth={1.3} />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1}`} />
            <DimV y1={oy + ph - d1p} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }

      const { ox, oy, pw, ph } = fitBox(LR, s1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${s1}`} />
        </>
      );
    }

    // 8. Branch / Shoe
    if (ft === 'Branch / Shoe') {
      const bevel = angleDeg < 82 ? Math.round(Math.min(W1 * 0.4, 140)) : 0;
      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1 + bevel, D1);
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W ${W1} (+${bevel})`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D ${D1}`} />
          </>
        );
      }
      const span = view === 'top' ? W1 + bevel : D1;
      const { scale, ox, oy, pw, ph } = fitBox(span, LR);
      const topW = view === 'top' ? W1 * scale : pw;
      return (
        <>
          <polygon
            points={`${ox},${oy + ph} ${ox + pw},${oy + ph} ${ox + topW},${oy} ${ox},${oy}`}
            fill={fillSteel}
            stroke={strokeSteel}
            strokeWidth={1.6}
          />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${span}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`L ${LR} · ${angleDeg}°`} />
        </>
      );
    }

    // 9. End Cap
    if (ft === 'End Cap') {
      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1, D1);
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <line x1={ox} y1={oy} x2={ox + pw} y2={oy + ph} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox + pw} y1={oy} x2={ox} y2={oy + ph} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }
      const span = view === 'top' ? W1 : D1;
      const { ox, oy, pw, ph } = fitBox(span, Math.max(30, LR));
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${span}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`Hem ${LR}`} />
        </>
      );
    }

    // 10. Round Straight & Round End Cap
    if (ft === 'Round Straight' || ft === 'Round End Cap') {
      const len = ft === 'Round End Cap' ? Math.max(35, LR) : Math.min(LR, settings.maxDuctLengthMm * 2);
      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1, W1);
        const r = Math.min(pw, ph) / 2;
        const cx = ox + pw / 2;
        const cy = oy + ph / 2;
        return (
          <>
            <circle cx={cx} cy={cy} r={r} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <circle cx={cx} cy={cy} r={Math.max(4, r - 4)} fill="none" stroke={strokeFlange} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={cx - r - 6} y1={cy} x2={cx + r + 6} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <line x1={cx} y1={cy - r - 6} x2={cx} y2={cy + r + 6} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <DimH x1={cx - r} x2={cx + r} yAnchor={cy + r} yDim={oy + ph + 18} label={`Ø${W1}`} />
          </>
        );
      }
      const { ox, oy, pw, ph } = fitBox(len, W1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          {showSeams && (
            <>
              <line x1={ox + pw * 0.25} y1={oy} x2={ox + pw * 0.35} y2={oy + ph} stroke={strokeFlange} strokeWidth={0.9} strokeDasharray="4 3" />
              <line x1={ox + pw * 0.65} y1={oy} x2={ox + pw * 0.75} y2={oy + ph} stroke={strokeFlange} strokeWidth={0.9} strokeDasharray="4 3" />
            </>
          )}
          <line x1={ox} y1={oy + ph / 2} x2={ox + pw} y2={oy + ph / 2} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${ft === 'Round End Cap' ? 'Skirt' : 'L'} ${LR}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`Ø${W1}`} />
        </>
      );
    }

    // 11. Round Gore Elbow
    if (ft === 'Round Elbow') {
      const gores = Math.max(3, Math.min(7, Math.round(item.goreCount || (angleDeg <= 50 ? 3 : 5))));
      const R = Math.max(W1 * 0.75, LR);
      const rad = W1 * 0.5;
      const theta = (angleDeg * Math.PI) / 180;
      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1, W1);
        const r = Math.min(pw, ph) / 2;
        const cx = ox + pw / 2;
        const cy = oy + ph / 2;
        return (
          <>
            <circle cx={cx} cy={cy} r={r} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <line x1={cx - r - 6} y1={cy} x2={cx + r + 6} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <line x1={cx} y1={cy - r - 6} x2={cx} y2={cy + r + 6} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <DimH x1={cx - r} x2={cx + r} yAnchor={cy + r} yDim={oy + ph + 18} label={`Ø${W1}`} />
          </>
        );
      }

      if (view === 'top') {
        const steps = 20;
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * theta;
          pts.push({ x: (R + rad) * Math.cos(a), y: (R + rad) * Math.sin(a) });
        }
        for (let i = steps; i >= 0; i--) {
          const a = (i / steps) * theta;
          pts.push({ x: Math.max(8, R - rad) * Math.cos(a), y: Math.max(8, R - rad) * Math.sin(a) });
        }
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        pts.forEach((p) => {
          minX = Math.min(minX, p.x); minY = Math.min(minY, p.y);
          maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y);
        });
        const { scale, ox, oy, ph } = fitBox(maxX - minX, maxY - minY);
        const mx = (x: number) => ox + (x - minX) * scale;
        const my = (y: number) => oy + (maxY - y) * scale;
        const polyStr = pts.map((p) => `${mx(p.x)},${my(p.y)}`).join(' ');
        const seamLines = Array.from({ length: gores - 1 }, (_, idx) => {
          const a = ((idx + 0.5) / (gores - 1)) * theta;
          const rIn = Math.max(8, R - rad);
          const rOut = R + rad;
          return {
            x1: mx(rIn * Math.cos(a)), y1: my(rIn * Math.sin(a)),
            x2: mx(rOut * Math.cos(a)), y2: my(rOut * Math.sin(a)),
          };
        });
        return (
          <>
            <polygon points={polyStr} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            {seamLines.map((sl, i) => (
              <line key={i} x1={sl.x1} y1={sl.y1} x2={sl.x2} y2={sl.y2} stroke={strokeFlange} strokeWidth={1.1} />
            ))}
            <DimH x1={mx(R - rad)} x2={mx(R + rad)} yAnchor={oy + ph} yDim={oy + ph + 18} label={`Ø${W1} · R${Math.round(R)}`} />
            <text x={ox + 4} y={oy + 12} fill="#1e3a8a" fontSize={9.5} fontFamily="JetBrains Mono" fontWeight="600">
              {angleDeg}° · {gores} gores
            </text>
          </>
        );
      }

      const span = R + rad;
      const { ox, oy, pw, ph } = fitBox(span, W1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`R+Ø/2 ${Math.round(span)}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`Ø${W1}`} />
        </>
      );
    }

    // 12. Round Reducer
    if (ft === 'Round Reducer') {
      if (view === 'front') {
        const maxD = Math.max(W1, W2);
        const { scale, ox, oy, pw, ph } = fitBox(maxD, maxD);
        const cx = ox + pw / 2;
        const cy = oy + ph / 2;
        const r1 = (W1 * scale) / 2;
        const r2 = (W2 * scale) / 2;
        return (
          <>
            <circle cx={cx} cy={cy} r={r1} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <circle cx={cx} cy={cy} r={r2} fill="rgba(2, 132, 199, 0.2)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={cx - r1 - 5} y1={cy} x2={cx + r1 + 5} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <line x1={cx} y1={cy - r1 - 5} x2={cx} y2={cy + r1 + 5} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <DimH x1={cx - r1} x2={cx + r1} yAnchor={cy + Math.max(r1, r2)} yDim={oy + ph + 18} label={`Ø1 ${W1} → Ø2 ${W2}`} />
          </>
        );
      }
      const { scale, ox, oy, pw, ph } = fitBox(LR, Math.max(W1, W2));
      const cy = oy + ph / 2;
      const h1 = (W1 * scale) / 2;
      const h2 = (W2 * scale) / 2;
      return (
        <>
          <polygon points={`${ox},${cy - h1} ${ox + pw},${cy - h2} ${ox + pw},${cy + h2} ${ox},${cy + h1}`} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={ox} y1={cy} x2={ox + pw} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={cy + Math.max(h1, h2)} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={cy - h1} y2={cy + h1} xAnchor={ox} xDim={ox - 20} label={`Ø${W1}`} />
          <DimV y1={cy - h2} y2={cy + h2} xAnchor={ox + pw} xDim={ox + pw + 20} label={`Ø${W2}`} />
        </>
      );
    }

    // 13. Round Tee / Lateral & Round Saddle Tap
    const isSaddle = ft === 'Round Saddle Tap';
    const tapRad = (Math.min(90, Math.max(30, angleDeg)) * Math.PI) / 180;
    const brSpan = isSaddle ? Math.max(120, LR) : Math.max(150, W1 * 0.5 + W2 * 0.65);
    const mainLen = isSaddle ? W1 * 1.4 : Math.max(W2 + 120, LR);

    if (view === 'front') {
      const r1 = W1 * 0.5;
      const totH = r1 + brSpan;
      const { scale, ox, oy, pw, ph } = fitBox(Math.max(W1, W2), totH);
      const rPx = r1 * scale;
      const cx = ox + pw / 2;
      const mainCy = oy + ph - rPx;
      const brW = W2 * scale;
      const brH = brSpan * scale;
      return (
        <>
          <circle
            cx={cx}
            cy={mainCy}
            r={rPx}
            fill={isSaddle ? 'rgba(148,163,184,0.18)' : fillSteel}
            stroke={isSaddle ? strokeCenter : strokeSteel}
            strokeDasharray={isSaddle ? '4 3' : undefined}
            strokeWidth={1.5}
          />
          <rect
            x={cx - brW / 2}
            y={mainCy - brH}
            width={brW}
            height={brH - rPx * 0.5}
            fill={fillSteel}
            stroke={strokeSteel}
            strokeWidth={1.6}
          />
          <DimH x1={cx - rPx} x2={cx + rPx} yAnchor={mainCy + rPx} yDim={oy + ph + 18} label={`Main Ø${W1}`} />
          <DimH x1={cx - brW / 2} x2={cx + brW / 2} yAnchor={mainCy - brH} yDim={oy - 14} label={`Tap Ø${W2}`} />
        </>
      );
    }

    const tapProjX = Math.cos(tapRad) * brSpan;
    const tapProjY = Math.sin(tapRad) * brSpan;
    const { scale, ox, oy, pw, ph } = fitBox(Math.max(mainLen, mainLen * 0.5 + tapProjX), W1 * 0.5 + tapProjY);
    const barH = W1 * scale;
    const barW = mainLen * scale;
    const barY = oy + ph - barH;
    const midX = ox + barW * 0.5;
    const brW = W2 * scale;
    return (
      <>
        <rect
          x={ox}
          y={barY}
          width={barW}
          height={barH}
          fill={isSaddle ? 'rgba(148,163,184,0.18)' : fillSteel}
          stroke={isSaddle ? strokeCenter : strokeSteel}
          strokeDasharray={isSaddle ? '4 3' : undefined}
          strokeWidth={1.5}
        />
        <rect
          x={midX - brW / 2}
          y={oy}
          width={brW}
          height={Math.max(18, barY - oy + barH * 0.25)}
          fill={fillSteel}
          stroke={strokeSteel}
          strokeWidth={1.6}
          transform={`rotate(${90 - angleDeg}, ${midX}, ${barY + barH * 0.25})`}
        />
        <DimH x1={ox} x2={ox + barW} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${Math.round(mainLen)} · ${angleDeg}°`} />
        <DimV y1={barY} y2={barY + barH} xAnchor={ox} xDim={ox - 20} label={`Ø${W1}`} />
      </>
    );
  };

  return (
    <div className="relative w-full h-full bg-[#eaf0f7] overflow-hidden select-none">
      <div className="pointer-events-none absolute top-1.5 left-2 z-10 px-1.5 py-0.5 rounded bg-white/90 border border-slate-300 text-[10px] font-mono font-semibold text-slate-700 tracking-wide">
        {VIEW_TITLES[view]}
      </div>

      <svg viewBox={`0 0 ${VB_W} ${VB_H}`} className="w-full h-full block">
        <defs>
          <pattern id={`ortho-grid-${view}`} width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke="rgba(148, 163, 184, 0.25)" strokeWidth="0.7" />
          </pattern>
          <marker id="camduct-arrow-end" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 0 1 L 6 3 L 0 5 z" fill="#1d4ed8" />
          </marker>
          <marker id="camduct-arrow-start" viewBox="0 0 6 6" refX="1" refY="3" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M 6 1 L 0 3 L 6 5 z" fill="#1d4ed8" />
          </marker>
        </defs>

        <rect x={0} y={0} width={VB_W} height={VB_H} fill={`url(#ortho-grid-${view})`} />
        {renderProjection()}
      </svg>
    </div>
  );
};

function polyStrSafe(pts: string): string {
  return pts || '0,0 10,0 10,10 0,10';
}
