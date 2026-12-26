import React from 'react';
import { DuctItem, FabricationSettings } from '../types/duct';
import { normalizeFittingType, resolveOffsetDimensionMm } from '../lib/constants';
import { scaleCustomPartGeometry } from '../lib/customLibrary';
import { computeVavBoxDimensions, parseSizePairMm } from '../lib/itemLibrary';
import { resolveReducerPositions } from '../lib/unfolding';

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
      <line x1={x1} y1={yAnchor} x2={x1} y2={yDim + dir * 4} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={x2} y1={yAnchor} x2={x2} y2={yDim + dir * 4} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line
        x1={minX}
        y1={yDim}
        x2={maxX}
        y2={yDim}
        stroke="#1d4ed8"
        strokeWidth={1.25}
        vectorEffect="non-scaling-stroke"
        markerStart="url(#camduct-arrow-start)"
        markerEnd="url(#camduct-arrow-end)"
      />
      <rect
        x={midX - label.length * 3.2 - 4}
        y={yDim - 7}
        width={label.length * 6.4 + 8}
        height={13}
        rx={2}
        fill="#d2dae3"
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
      <line x1={xAnchor} y1={y1} x2={xDim + dir * 4} y2={y1} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line x1={xAnchor} y1={y2} x2={xDim + dir * 4} y2={y2} stroke="#64748b" strokeWidth={1} vectorEffect="non-scaling-stroke" />
      <line
        x1={xDim}
        y1={minY}
        x2={xDim}
        y2={maxY}
        stroke="#1d4ed8"
        strokeWidth={1.25}
        vectorEffect="non-scaling-stroke"
        markerStart="url(#camduct-arrow-start)"
        markerEnd="url(#camduct-arrow-end)"
      />
      <rect
        x={xDim - label.length * 3.1 - 3}
        y={midY - 7}
        width={label.length * 6.2 + 6}
        height={13}
        rx={2}
        fill="#d2dae3"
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
    const specs = item.custom_specs ?? {};
    const libId = item.lib_id;
    const isVav =
      libId === 'lib-unit-vav' || specs.inlet_dia_mm !== undefined || specs.vav_type !== undefined;
    const isVcd =
      libId === 'lib-acc-vcd' || specs.blade_action !== undefined || specs.operation !== undefined;
    const isHoodWall =
      libId === 'lib-hood-wall' || specs.rear_height_mm !== undefined || specs.front_height_mm !== undefined;
    const isHoodIsland =
      !isHoodWall &&
      (libId === 'lib-hood-isl' || specs.baffle_filter_qty !== undefined || specs.light_cutouts_qty !== undefined);
    const isFilterBox =
      libId === 'lib-box-flt' || specs.stages !== undefined || specs.filter_qty !== undefined;
    const isGooseneck =
      libId === 'lib-fit-gsn' || specs.bird_mesh !== undefined || specs.drop_length_mm !== undefined;

    // 1A. VAV Terminal Box Assembly (Rectangular Box + Round Inlet Spigot & Damper + DDC Control Box)
    if (isVav) {
      const { boxW, boxH, boxL, inletDia } = computeVavBoxDimensions(specs);
      const isMulti = specs.discharge_config === 'Multi-Spigot Plenum';
      const spigotProj = 95;
      const ctrlW = 65;

      if (view === 'front') {
        const { scale, ox, oy, pw, ph } = fitBox(boxW + ctrlW, boxH);
        const bw = boxW * scale;
        const bh = boxH * scale;
        const cx = ox + bw * 0.5;
        const cy = oy + bh * 0.5;
        const rIn = Math.min(bw, bh) * 0.45 * (inletDia / Math.min(boxW, boxH));
        const rSpigot = Math.max(8, Math.min(Math.min(bw, bh) * 0.44, (inletDia * 0.5) * scale));
        const ctrlPx = ctrlW * scale;
        return (
          <>
            <rect x={ox} y={oy} width={bw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <circle cx={cx} cy={cy} r={Math.max(rIn, rSpigot)} fill="rgba(2, 132, 199, 0.22)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={cx - rSpigot * 0.85} y1={cy - 4} x2={cx + rSpigot * 0.85} y2={cy + 4} stroke={strokeSteel} strokeWidth={1.2} />
            <rect x={ox + bw} y={oy + ph * 0.22} width={ctrlPx} height={ph * 0.56} fill="rgba(2, 132, 199, 0.28)" stroke={strokeSteel} strokeWidth={1.3} />
            <line x1={ox} y1={cy} x2={ox + bw} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <DimH x1={ox} x2={ox + bw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`Box W ${boxW} · Ø${inletDia}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox} xDim={ox - 20} label={`H ${boxH}`} />
          </>
        );
      }

      const spanY = view === 'top' ? boxW + ctrlW : boxH;
      const totLen = spigotProj + boxL + (isMulti ? 70 : 0);
      const { scale, ox, oy, pw, ph } = fitBox(totLen, spanY);
      const spW = spigotProj * scale;
      const bwPx = boxL * scale;
      const boxX = ox + spW;
      const boxHpx = (view === 'top' ? boxW : boxH) * scale;
      const boxY = oy;
      const inH = inletDia * scale;
      const inY = boxY + (boxHpx - inH) * 0.5;
      return (
        <>
          {/* Round Inlet Spigot */}
          <rect x={ox} y={inY} width={spW} height={inH} fill="rgba(2, 132, 199, 0.22)" stroke={strokeFlange} strokeWidth={1.4} />
          <line x1={ox + spW * 0.35} y1={inY + 2} x2={ox + spW * 0.65} y2={inY + inH - 2} stroke={strokeSteel} strokeWidth={1.2} />
          {/* Main VAV Box */}
          <rect x={boxX} y={boxY} width={bwPx} height={boxHpx} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          {/* DDC Control Box */}
          {view === 'top' ? (
            <rect x={boxX + bwPx * 0.14} y={boxY + boxHpx} width={bwPx * 0.3} height={ctrlW * scale} fill="rgba(2, 132, 199, 0.28)" stroke={strokeSteel} strokeWidth={1.2} />
          ) : (
            <rect x={boxX + bwPx * 0.14} y={boxY + boxHpx * 0.2} width={bwPx * 0.3} height={boxHpx * 0.6} fill="rgba(2, 132, 199, 0.2)" stroke={strokeDash} strokeWidth={1} strokeDasharray="3 2" />
          )}
          {/* Multi-spigot collars if selected */}
          {isMulti && (
            <>
              <rect x={boxX + bwPx} y={boxY + boxHpx * 0.18} width={70 * scale} height={boxHpx * 0.26} fill="rgba(2, 132, 199, 0.22)" stroke={strokeFlange} strokeWidth={1.2} />
              <rect x={boxX + bwPx} y={boxY + boxHpx * 0.56} width={70 * scale} height={boxHpx * 0.26} fill="rgba(2, 132, 199, 0.22)" stroke={strokeFlange} strokeWidth={1.2} />
            </>
          )}
          <line x1={ox} y1={boxY + boxHpx * 0.5} x2={ox + pw} y2={boxY + boxHpx * 0.5} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={boxX} x2={boxX + bwPx} yAnchor={boxY + boxHpx} yDim={oy + ph + 18} label={`Box L ${boxL}`} />
          <DimV y1={boxY} y2={boxY + boxHpx} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${view === 'top' ? `W ${boxW}` : `H ${boxH}`}`} />
        </>
      );
    }

    // 1B. Volume Control Damper (VCD) with Blades & Actuator/Quadrant
    if (isVcd) {
      const isRound = specs.shape === 'Round';
      const bladeCount = Math.max(2, Math.min(6, Math.round(D1 / 125)));
      if (view === 'front') {
        if (isRound) {
          const { ox, oy, pw, ph } = fitBox(W1 + 45, W1);
          const r = Math.min(pw * 0.85, ph) * 0.5;
          const cx = ox + r;
          const cy = oy + ph * 0.5;
          return (
            <>
              <circle cx={cx} cy={cy} r={r} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
              <line x1={cx - r} y1={cy} x2={cx + r + 14} y2={cy} stroke={strokeSteel} strokeWidth={1.4} />
              <rect x={cx + r + 2} y={cy - 12} width={14} height={24} fill="rgba(2, 132, 199, 0.28)" stroke={strokeSteel} strokeWidth={1.2} />
              <DimH x1={cx - r} x2={cx + r} yAnchor={cy + r} yDim={oy + ph + 18} label={`VCD Ø${W1}`} />
            </>
          );
        }
        const { ox, oy, pw, ph } = fitBox(W1 + 45, D1);
        const bw = pw * 0.88;
        return (
          <>
            <rect x={ox} y={oy} width={bw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            {Array.from({ length: bladeCount }, (_, i) => {
              const y = oy + ((i + 0.5) / bladeCount) * ph;
              return <line key={i} x1={ox + 2} y1={y} x2={ox + bw - 2} y2={y} stroke={strokeFlange} strokeWidth={1.3} />;
            })}
            <rect x={ox + bw} y={oy + ph * 0.3} width={12} height={ph * 0.4} fill="rgba(2, 132, 199, 0.28)" stroke={strokeSteel} strokeWidth={1.2} />
            <DimH x1={ox} x2={ox + bw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox} xDim={ox - 20} label={`D ${D1}`} />
          </>
        );
      }

      const dSpan = view === 'top' ? W1 + 45 : D1;
      const { ox, oy, pw, ph } = fitBox(LR, dSpan);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={view === 'top' ? ph * 0.88 : ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          {!isRound && view === 'side' && Array.from({ length: bladeCount }, (_, i) => {
            const cy = oy + ((i + 0.5) / bladeCount) * ph;
            const tilt = specs.blade_action === 'Parallel' || i % 2 === 0 ? 1 : -1;
            return <line key={i} x1={ox + pw * 0.25} y1={cy - 6 * tilt} x2={ox + pw * 0.75} y2={cy + 6 * tilt} stroke={strokeSteel} strokeWidth={1.4} />;
          })}
          {view === 'top' && (
            <rect x={ox + pw * 0.35} y={oy + ph * 0.88} width={pw * 0.3} height={ph * 0.12} fill="rgba(2, 132, 199, 0.28)" stroke={strokeSteel} strokeWidth={1.2} />
          )}
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`Depth ${LR}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${view === 'top' ? `W ${W1}` : `H ${D1}`}`} />
        </>
      );
    }

    // 1C. Kitchen Hood (Island & Wall Mounted) — PLAIN TOP WITHOUT OPENING + Centered / Side Flat
    if (isHoodIsland || isHoodWall) {
      const isIsland = isHoodIsland;
      const L = Math.max(400, Number(specs.length_mm || W1) || 2000);
      const W = Math.max(400, Number(specs.width_mm || D1) || 1100);
      const frontH = Math.max(200, Number((isIsland ? specs.height_mm : specs.front_height_mm) || LR));
      const rearH = Math.max(200, Number((isIsland ? specs.height_mm : specs.rear_height_mm) || LR));
      const maxH = Math.max(frontH, rearH);
      const sp = parseSizePairMm(String(specs.exhaust_spigot_size ?? '500x350'), 500, 350);
      const crownL = Math.min(L, Math.max(Math.round(L * 0.65), sp.w + 160));
      const crownW = Math.min(W, Math.max(Math.round(W * 0.55), sp.h + 140));
      const hoodAlign = String(specs.hood_alignment ?? 'Centered');
      const isLeftFlat = hoodAlign === 'Left Side Flat' || hoodAlign === 'Side Flat (Left)';
      const isRightFlat = hoodAlign === 'Right Side Flat' || hoodAlign === 'Side Flat (Right)';
      const isFrontFlat = isIsland && hoodAlign === 'Side Flat (Front)';
      const isRearFlat = isIsland && hoodAlign === 'Side Flat (Rear)';

      const b1L = isLeftFlat ? 0 : isRightFlat ? L - crownL : (L - crownL) / 2;
      const b1Front = isIsland
        ? isFrontFlat ? 0 : isRearFlat ? W - crownW : (W - crownW) / 2
        : 0; // Wall rear edge flush at y=0 (top of plan view)

      if (view === 'top') {
        const { scale, ox, oy, pw, ph } = fitBox(L, W);
        const cx0 = ox + b1L * scale;
        const cy0 = oy + b1Front * scale;
        const cwPx = crownL * scale;
        const chPx = crownW * scale;
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            {/* Plain Solid Top Crown Deck (No Cutout) */}
            <rect x={cx0} y={cy0} width={cwPx} height={chPx} fill="rgba(2, 132, 199, 0.22)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={ox} y1={oy} x2={cx0} y2={cy0} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox + pw} y1={oy} x2={cx0 + cwPx} y2={cy0} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox} y1={oy + ph} x2={cx0} y2={cy0 + chPx} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={ox + pw} y1={oy + ph} x2={cx0 + cwPx} y2={cy0 + chPx} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <text x={cx0 + cwPx / 2} y={cy0 + chPx / 2 + 2} textAnchor="middle" fill="#1e3a8a" fontSize={8.5} fontFamily="JetBrains Mono" fontWeight="700">
              PLAIN TOP (NO CUTOUT)
            </text>
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`Hood L ${L}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`W ${W}`} />
          </>
        );
      }

      if (view === 'front') {
        const { scale, ox, oy, pw, ph } = fitBox(L, maxH);
        const tx1 = ox + b1L * scale;
        const tx2 = ox + (b1L + crownL) * scale;
        const topY = oy + (maxH - rearH) * scale;
        const botY = oy + ph;
        return (
          <>
            <polygon points={`${ox},${botY} ${ox + pw},${botY} ${tx2},${topY} ${tx1},${topY}`} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <DimH x1={ox} x2={ox + pw} yAnchor={botY} yDim={botY + 18} label={`L ${L} (${hoodAlign})`} />
            <DimV y1={topY} y2={botY} xAnchor={ox + pw} xDim={ox + pw + 22} label={`H ${maxH}`} />
          </>
        );
      }

      const { scale, ox, oy, pw, ph } = fitBox(W, maxH);
      const tx1 = ox + b1Front * scale;
      const tx2 = ox + (b1Front + crownW) * scale;
      const yTopRear = oy;
      const yTopFront = oy + (maxH - frontH) * scale;
      const botY = oy + ph;
      return (
        <>
          <polygon points={`${ox},${botY} ${ox + pw},${botY} ${tx2},${yTopFront} ${tx1},${yTopRear}`} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={botY} yDim={botY + 18} label={`W ${W}`} />
          <DimV y1={yTopRear} y2={botY} xAnchor={ox} xDim={ox - 20} label={`H ${maxH}`} />
        </>
      );
    }

    // 1D. Filter Box & Gooseneck
    if (isFilterBox) {
      const boxLen = Math.max(150, Number(specs.box_length_mm || LR));
      if (view === 'front') {
        const { ox, oy, pw, ph } = fitBox(W1, D1);
        return (
          <>
            <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <rect x={ox + 6} y={oy + 6} width={pw - 12} height={ph - 12} fill="none" stroke={strokeFlange} strokeWidth={1.1} strokeDasharray="5 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`Filter Box ${W1}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D ${D1}`} />
          </>
        );
      }
      const spanY = view === 'top' ? W1 : D1;
      const { ox, oy, pw, ph } = fitBox(boxLen, spanY);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={ox + pw * 0.38} y1={oy} x2={ox + pw * 0.62} y2={oy + ph} stroke={strokeFlange} strokeWidth={1.4} strokeDasharray="4 2" />
          <rect x={ox + pw * 0.14} y={oy + ph * 0.12} width={pw * 0.72} height={ph * 0.76} fill="none" stroke={strokeDash} strokeWidth={1} strokeDasharray="6 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${boxLen} · Door: ${specs.access_side ?? 'Right'}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${spanY}`} />
        </>
      );
    }

    if (isGooseneck) {
      const throatR = Math.max(100, Number(specs.throat_radius_mm ?? 200));
      const dropL = Math.max(100, Number(specs.drop_length_mm ?? 350));
      const gAng = Number(specs.angle_deg ?? 180);
      if (view === 'side') {
        const archW = throatR * 2 + D1 * 2;
        const archH = throatR + D1 + dropL * 0.4;
        const { scale, ox, oy, pw, ph } = fitBox(archW, archH);
        const rIn = throatR * scale;
        const rOut = (throatR + D1) * scale;
        const cx = ox + pw * 0.5;
        const cy = oy + rOut;
        const baseD = (dropL * 0.35) * scale;
        return (
          <>
            <path
              d={`M ${cx + rIn} ${cy + baseD} L ${cx + rIn} ${cy} A ${rIn} ${rIn} 0 0 0 ${cx - rIn} ${cy} L ${cx - rIn} ${cy + baseD} L ${cx - rOut} ${cy + baseD} L ${cx - rOut} ${cy} A ${rOut} ${rOut} 0 0 1 ${cx + rOut} ${cy} L ${cx + rOut} ${cy + baseD} Z`}
              fill={fillSteel}
              stroke={strokeSteel}
              strokeWidth={1.6}
            />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${gAng}° · R${throatR}`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`Drop ${dropL}`} />
          </>
        );
      }
      const { ox, oy, pw, ph } = fitBox(W1, view === 'top' ? throatR * 2 + D1 * 2 : D1);
      return (
        <>
          <rect x={ox} y={oy} width={pw} height={ph} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`${W1} · ${specs.bird_mesh ?? 'Mesh'}`} />
          <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`${D1}`} />
        </>
      );
    }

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

    // 6. Concentric / Eccentric Reducer (All 7 Alignments)
    if (ft === 'Concentric Reducer' || ft === 'Eccentric Reducer') {
      const pos = resolveReducerPositions(item, ft === 'Eccentric Reducer');
      if (view === 'front') {
        const { scale, ox, oy, pw, ph } = fitBox(pos.maxW, pos.maxD);
        const w1p = W1 * scale, d1p = D1 * scale;
        const w2p = W2 * scale, d2p = D2 * scale;
        const x1 = ox + pos.b1L * scale;
        const y1 = oy + (pos.maxD - pos.b1B - D1) * scale;
        const x2 = ox + pos.b2L * scale;
        const y2 = oy + (pos.maxD - pos.b2B - D2) * scale;
        return (
          <>
            <rect x={x1} y={y1} width={w1p} height={d1p} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <rect x={x2} y={y2} width={w2p} height={d2p} fill="rgba(2, 132, 199, 0.18)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1 + w1p} y1={y1} x2={x2 + w2p} y2={y2} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1} y1={y1 + d1p} x2={x2} y2={y2 + d2p} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <line x1={x1 + w1p} y1={y1 + d1p} x2={x2 + w2p} y2={y2 + d2p} stroke={strokeDash} strokeWidth={0.9} strokeDasharray="4 3" />
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`W1 ${W1} → W2 ${W2} (${pos.alignLabel})`} />
            <DimV y1={oy} y2={oy + ph} xAnchor={ox + pw} xDim={ox + pw + 22} label={`D1 ${D1}`} />
          </>
        );
      }

      const maxSpan = view === 'top' ? pos.maxW : pos.maxD;
      const { scale, ox, oy, pw, ph } = fitBox(LR, maxSpan);
      const yTop1 = view === 'top'
        ? oy + pos.b1L * scale
        : oy + (pos.maxD - pos.b1B - D1) * scale;
      const yBot1 = yTop1 + (view === 'top' ? W1 : D1) * scale;
      const yTop2 = view === 'top'
        ? oy + pos.b2L * scale
        : oy + (pos.maxD - pos.b2B - D2) * scale;
      const yBot2 = yTop2 + (view === 'top' ? W2 : D2) * scale;
      return (
        <>
          <polygon
            points={`${ox},${yTop1} ${ox + pw},${yTop2} ${ox + pw},${yBot2} ${ox},${yBot1}`}
            fill={fillSteel}
            stroke={strokeSteel}
            strokeWidth={1.6}
          />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={yTop1} y2={yBot1} xAnchor={ox} xDim={ox - 20} label={`${view === 'top' ? W1 : D1}`} />
          <DimV y1={yTop2} y2={yBot2} xAnchor={ox + pw} xDim={ox + pw + 20} label={`${view === 'top' ? W2 : D2}`} />
        </>
      );
    }

    // 7. Offset (Horizontal / Vertical)
    if (ft === 'Offset') {
      const isVert = item.offsetDirection === 'vertical';
      const shift = Math.round(
        resolveOffsetDimensionMm(item, settings.fittingDefaults?.offsetDefaultMm ?? 250)
      );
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
            <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
            <DimV y1={my(shift)} y2={my(0)} xAnchor={ox + pw} xDim={ox + pw + 24} label={`Off ${shift} mm`} />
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

    // 12. Round Reducer (Centered vs Side-Flat Eccentric)
    if (ft === 'Round Reducer') {
      const isSideFlat = Boolean(item.eccentricAlign && item.eccentricAlign !== 'centered');
      if (view === 'front') {
        const maxD = Math.max(W1, W2);
        const { scale, ox, oy, pw, ph } = fitBox(maxD, maxD);
        const cx = ox + pw / 2;
        const r1 = (W1 * scale) / 2;
        const r2 = (W2 * scale) / 2;
        const cy1 = oy + ph / 2;
        const cy2 = isSideFlat ? cy1 + (r1 - r2) : cy1;
        return (
          <>
            <circle cx={cx} cy={cy1} r={r1} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
            <circle cx={cx} cy={cy2} r={r2} fill="rgba(2, 132, 199, 0.2)" stroke={strokeFlange} strokeWidth={1.4} />
            <line x1={cx - r1 - 5} y1={cy1} x2={cx + r1 + 5} y2={cy1} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <line x1={cx} y1={cy1 - r1 - 5} x2={cx} y2={cy1 + r1 + 5} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="6 3 2 3" />
            <DimH x1={cx - r1} x2={cx + r1} yAnchor={cy1 + Math.max(r1, r2)} yDim={oy + ph + 18} label={`Ø1 ${W1} → Ø2 ${W2}${isSideFlat ? ' (Flat)' : ''}`} />
          </>
        );
      }
      const { scale, ox, oy, pw, ph } = fitBox(LR, Math.max(W1, W2));
      const cy = oy + ph / 2;
      const h1 = W1 * scale;
      const h2 = W2 * scale;
      const yTop1 = isSideFlat && view === 'side' ? oy + ph - h1 : cy - h1 / 2;
      const yTop2 = isSideFlat && view === 'side' ? oy + ph - h2 : cy - h2 / 2;
      const yBot1 = yTop1 + h1;
      const yBot2 = yTop2 + h2;
      return (
        <>
          <polygon points={`${ox},${yTop1} ${ox + pw},${yTop2} ${ox + pw},${yBot2} ${ox},${yBot1}`} fill={fillSteel} stroke={strokeSteel} strokeWidth={1.6} />
          <line x1={ox} y1={cy} x2={ox + pw} y2={cy} stroke={strokeCenter} strokeWidth={0.8} strokeDasharray="7 3 2 3" />
          <DimH x1={ox} x2={ox + pw} yAnchor={oy + ph} yDim={oy + ph + 18} label={`L ${LR}`} />
          <DimV y1={yTop1} y2={yBot1} xAnchor={ox} xDim={ox - 20} label={`Ø${W1}`} />
          <DimV y1={yTop2} y2={yBot2} xAnchor={ox + pw} xDim={ox + pw + 20} label={`Ø${W2}`} />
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
    <div className="relative w-full h-full bg-[#d2dae3] overflow-hidden select-none">
      <div className="pointer-events-none absolute top-1.5 left-2 z-10 px-1.5 py-0.5 rounded bg-white/90 border border-slate-300 text-[10px] font-mono font-semibold text-slate-700 tracking-wide">
        {VIEW_TITLES[view]}
      </div>

      <svg
        viewBox={`0 0 ${VB_W} ${VB_H}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
      >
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
