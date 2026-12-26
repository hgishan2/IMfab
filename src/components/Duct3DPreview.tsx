import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Box, Columns2, Grid, Layers, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import { DuctItem, FabricationSettings } from '../types/duct';
import {
  getFittingCatalogEntry,
  normalizeFittingType,
  resolveOffsetDimensionMm,
} from '../lib/constants';
import { scaleCustomPartGeometry } from '../lib/customLibrary';
import {
  computeVavBoxDimensions,
  parseSizePairMm,
  resolveHoodEccentricAlign,
} from '../lib/itemLibrary';
import { resolveReducerPositions, summarizeDuctItem } from '../lib/unfolding';
import { DuctOrthoViews } from './DuctOrthoViews';

type LibPreviewRole =
  | 'vav'
  | 'vcd'
  | 'hood_island'
  | 'hood_wall'
  | 'filter_box'
  | 'gooseneck'
  | null;

function detectLibRole(item: DuctItem): LibPreviewRole {
  const specs = item.custom_specs ?? {};
  const id = item.lib_id;
  if (id === 'lib-unit-vav' || specs.inlet_dia_mm !== undefined || specs.vav_type !== undefined) {
    return 'vav';
  }
  if (id === 'lib-acc-vcd' || specs.blade_action !== undefined || specs.operation !== undefined) {
    return 'vcd';
  }
  if (id === 'lib-hood-wall' || specs.rear_height_mm !== undefined || specs.front_height_mm !== undefined) {
    return 'hood_wall';
  }
  if (id === 'lib-hood-isl' || specs.baffle_filter_qty !== undefined || specs.light_cutouts_qty !== undefined) {
    return 'hood_island';
  }
  if (id === 'lib-box-flt' || specs.stages !== undefined || specs.filter_qty !== undefined) {
    return 'filter_box';
  }
  if (id === 'lib-fit-gsn' || specs.bird_mesh !== undefined || specs.drop_length_mm !== undefined) {
    return 'gooseneck';
  }
  return null;
}

interface Duct3DPreviewProps {
  item: DuctItem | null;
  settings: FabricationSettings;
  compact?: boolean;
  fillHeight?: boolean;
}

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
      obj.geometry.dispose();
      const mat = obj.material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
    }
  });
}

function addShellGeometry(
  group: THREE.Group,
  geo: THREE.BufferGeometry,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  wireframe: boolean
) {
  group.add(new THREE.Mesh(geo, outerMat));
  if (!wireframe) {
    group.add(new THREE.Mesh(geo, innerMat));
  }
}

/**
 * Hollow open-ended rectangular flange frame (with real center hole) so duct interior stays visible
 */
function buildHollowFlangeFrame(
  w: number,
  h: number,
  rimPad: number,
  thickness: number,
  flangeMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial
): THREE.Group {
  const frameGroup = new THREE.Group();
  const ow = w + rimPad * 2;
  const oh = h + rimPad * 2;

  const shape = new THREE.Shape();
  shape.moveTo(-ow / 2, -oh / 2);
  shape.lineTo(ow / 2, -oh / 2);
  shape.lineTo(ow / 2, oh / 2);
  shape.lineTo(-ow / 2, oh / 2);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-w / 2, -h / 2);
  hole.lineTo(-w / 2, h / 2);
  hole.lineTo(w / 2, h / 2);
  hole.lineTo(w / 2, -h / 2);
  hole.closePath();
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  geo.translate(0, 0, -thickness / 2);

  frameGroup.add(new THREE.Mesh(geo, flangeMat));
  frameGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), edgeMat));
  return frameGroup;
}

/**
 * Open-ended hollow rectangular duct shell (4 walls, open on Z ends so inside is visible)
 */
function buildHollowRectTube(
  w: number,
  h: number,
  len: number,
  flangeDepth: number,
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  flangeMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
  wireframe: boolean
): THREE.Group {
  const group = new THREE.Group();
  const ringA = makeRectLoop(0, 0, -len / 2, w, h);
  const ringB = makeRectLoop(0, 0, len / 2, w, h);
  group.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));

  if (flangeDepth > 0) {
    const collarT = Math.max(0.014, flangeDepth * 0.0007);
    const rimPad = Math.max(0.024, Math.min(w, h) * 0.065);
    [-len / 2, len / 2].forEach((zPos) => {
      const frame = buildHollowFlangeFrame(w, h, rimPad, collarT, flangeMat, edgeMat);
      frame.position.z = zPos;
      group.add(frame);
    });
  }
  return group;
}

/**
 * Lofted hollow shell between two rectangular/polygonal closed loops in 3D space (open on both ends)
 */
function buildLoftedQuadRing(
  ringA: THREE.Vector3[],
  ringB: THREE.Vector3[],
  outerMat: THREE.Material,
  innerMat: THREE.Material,
  edgeMat: THREE.LineBasicMaterial,
  wireframe: boolean
): THREE.Group {
  const group = new THREE.Group();
  const n = ringA.length;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < n; i++) {
    positions.push(ringA[i].x, ringA[i].y, ringA[i].z);
  }
  for (let i = 0; i < n; i++) {
    positions.push(ringB[i].x, ringB[i].y, ringB[i].z);
  }

  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n;
    const a0 = i;
    const a1 = next;
    const b0 = n + i;
    const b1 = n + next;
    indices.push(a0, a1, b1, a0, b1, b0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  addShellGeometry(group, geo, outerMat, innerMat, wireframe);

  const edgeGeo = new THREE.EdgesGeometry(geo, 22);
  const edges = new THREE.LineSegments(edgeGeo, edgeMat);
  group.add(edges);

  return group;
}

function makeRectLoop(
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number
): THREE.Vector3[] {
  const hw = w * 0.5;
  const hh = h * 0.5;
  return [
    new THREE.Vector3(cx - hw, cy - hh, cz),
    new THREE.Vector3(cx + hw, cy - hh, cz),
    new THREE.Vector3(cx + hw, cy + hh, cz),
    new THREE.Vector3(cx - hw, cy + hh, cz),
  ];
}

function buildDuctCompositeMesh(
  item: DuctItem,
  wireframe: boolean,
  showSeamsAndFlanges: boolean,
  defaultOffsetMm = 250
): THREE.Group {
  const S = 0.001; // 1 unit = 1 meter (1000 mm)
  const ft = normalizeFittingType(item.fittingType);

  const outerMat = new THREE.MeshStandardMaterial({
    color: 0x60a5fa,
    metalness: 0.18,
    roughness: 0.42,
    wireframe,
    side: wireframe ? THREE.DoubleSide : THREE.FrontSide,
  });

  const innerMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    metalness: 0.1,
    roughness: 0.65,
    side: THREE.BackSide,
  });

  const seamMat = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    metalness: 0.22,
    roughness: 0.35,
    wireframe,
    side: THREE.DoubleSide,
  });

  const flangeMat = new THREE.MeshStandardMaterial({
    color: 0x3b82f6,
    metalness: 0.22,
    roughness: 0.45,
    wireframe,
    side: THREE.DoubleSide,
  });

  const edgeMat = new THREE.LineBasicMaterial({
    color: 0x1e3a8a,
    transparent: true,
    opacity: wireframe ? 0.92 : 0.72,
  });

  const root = new THREE.Group();
  const W1 = Math.max(50, item.width1) * S;
  const D1 = Math.max(50, item.depth1) * S;
  const W2 = Math.max(50, item.width2 || item.width1) * S;
  const D2 = Math.max(50, item.depth2 || item.depth1) * S;
  const LR = Math.max(40, item.lengthOrRadius || 400) * S;
  const hasFlange = showSeamsAndFlanges && !item.flangeType.toLowerCase().includes('raw');
  const flangeRim = hasFlange ? 0.028 : 0;

  const specs = item.custom_specs ?? {};
  const libRole = detectLibRole(item);

  const buildPlateWithCircleCutouts = (
    pw: number,
    ph: number,
    holes: { cx: number; cy: number; r: number }[]
  ): THREE.Group => {
    const grp = new THREE.Group();
    const shape = new THREE.Shape();
    shape.moveTo(-pw / 2, -ph / 2);
    shape.lineTo(pw / 2, -ph / 2);
    shape.lineTo(pw / 2, ph / 2);
    shape.lineTo(-pw / 2, ph / 2);
    shape.closePath();

    for (const h of holes) {
      const safeR = Math.min(h.r, Math.min(pw, ph) * 0.44);
      if (safeR <= 0.008) continue;
      const holePath = new THREE.Path();
      holePath.absarc(h.cx, h.cy, safeR, 0, Math.PI * 2, true);
      shape.holes.push(holePath);
    }

    const geo = new THREE.ShapeGeometry(shape, 28);
    const doublePlateMat = new THREE.MeshStandardMaterial({
      color: 0x4e91ec,
      metalness: 0.18,
      roughness: 0.44,
      wireframe,
      side: THREE.DoubleSide,
    });
    grp.add(new THREE.Mesh(geo, doublePlateMat));
    grp.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 22), edgeMat));
    return grp;
  };

  if (libRole === 'vav') {
    const vavDim = computeVavBoxDimensions(specs);
    const bw = vavDim.boxW * S;
    const bh = vavDim.boxH * S;
    const bl = Math.min(2.0, Math.max(0.32, vavDim.boxL * S));
    const rIn = Math.min(Math.min(bw, bh) * 0.44, vavDim.inletDia * 0.5 * S);
    const spigotLen = 0.095;
    const isMultiSpigot = specs.discharge_config === 'Multi-Spigot Plenum';

    // Rectangular VAV Casing Box (open shell)
    root.add(
      buildHollowRectTube(
        bw,
        bh,
        bl,
        isMultiSpigot ? 0 : hasFlange ? 35 : 0,
        outerMat,
        innerMat,
        flangeMat,
        edgeMat,
        wireframe
      )
    );

    // Inlet End Plate at -Z with circular cutout
    const inletPlate = buildPlateWithCircleCutouts(bw, bh, [{ cx: 0, cy: 0, r: rIn }]);
    inletPlate.position.z = -bl * 0.5;
    root.add(inletPlate);

    // Protruding Round Inlet Spigot Barrel
    const spGeo = new THREE.CylinderGeometry(rIn, rIn, spigotLen, 28, 1, true);
    spGeo.rotateX(Math.PI / 2);
    const spGroup = new THREE.Group();
    addShellGeometry(spGroup, spGeo, seamMat, innerMat, wireframe);
    spGroup.position.z = -bl * 0.5 - spigotLen * 0.5;
    root.add(spGroup);

    // Circular Damper Blade Disc & Shaft inside Inlet Spigot
    const bladeGeo = new THREE.CircleGeometry(rIn * 0.9, 24);
    const bladeMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      metalness: 0.3,
      roughness: 0.35,
      wireframe,
      side: THREE.DoubleSide,
    });
    const bladeDisc = new THREE.Mesh(bladeGeo, bladeMat);
    bladeDisc.position.z = -bl * 0.5 - spigotLen * 0.45;
    bladeDisc.rotation.y = 0.58;
    root.add(bladeDisc);

    const shaftGeo = new THREE.CylinderGeometry(0.006, 0.006, rIn * 2 + 0.04, 10);
    const shaftMesh = new THREE.Mesh(shaftGeo, flangeMat);
    shaftMesh.position.z = -bl * 0.5 - spigotLen * 0.45;
    root.add(shaftMesh);

    // DDC Controller Enclosure Box mounted on +X side wall
    const ctrlW = 0.065;
    const ctrlH = Math.min(bh * 0.72, 0.2);
    const ctrlL = Math.min(bl * 0.36, 0.24);
    const ctrlGeo = new THREE.BoxGeometry(ctrlW, ctrlH, ctrlL);
    const ctrlMesh = new THREE.Mesh(ctrlGeo, seamMat);
    ctrlMesh.position.set(bw * 0.5 + ctrlW * 0.5, 0, -bl * 0.16);
    root.add(ctrlMesh);
    const ctrlEdge = new THREE.LineSegments(new THREE.EdgesGeometry(ctrlGeo), edgeMat);
    ctrlEdge.position.copy(ctrlMesh.position);
    root.add(ctrlEdge);

    // Multi-Spigot Discharge End Plate + Collars when selected
    if (isMultiSpigot) {
      const rSp = Math.min(bw * 0.18, bh * 0.34, 0.09);
      const offSp = bw * 0.24;
      const outPlate = buildPlateWithCircleCutouts(bw, bh, [
        { cx: -offSp, cy: 0, r: rSp },
        { cx: offSp, cy: 0, r: rSp },
      ]);
      outPlate.position.z = bl * 0.5;
      root.add(outPlate);

      [-offSp, offSp].forEach((oxPos) => {
        const outSpGeo = new THREE.CylinderGeometry(rSp, rSp, 0.07, 22, 1, true);
        outSpGeo.rotateX(Math.PI / 2);
        const og = new THREE.Group();
        addShellGeometry(og, outSpGeo, seamMat, innerMat, wireframe);
        og.position.set(oxPos, 0, bl * 0.5 + 0.035);
        root.add(og);
      });
    }
  } else if (libRole === 'vcd') {
    const isRound = specs.shape === 'Round';
    const vcdDepth = Math.max(0.09, LR);
    const isParallel = specs.blade_action === 'Parallel';

    if (isRound) {
      const rad = W1 * 0.5;
      const barrel = new THREE.CylinderGeometry(rad, rad, vcdDepth, 32, 1, true);
      barrel.rotateX(Math.PI / 2);
      addShellGeometry(root, barrel, outerMat, innerMat, wireframe);

      const bladeGeo = new THREE.CircleGeometry(rad * 0.92, 28);
      const bladeMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.28,
        roughness: 0.35,
        wireframe,
        side: THREE.DoubleSide,
      });
      const disc = new THREE.Mesh(bladeGeo, bladeMat);
      disc.rotation.x = 0.62;
      root.add(disc);

      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, W1 + 0.055, 10), flangeMat);
      axle.rotation.z = Math.PI / 2;
      root.add(axle);

      const quad = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.08, 0.08), seamMat);
      quad.position.set(rad + 0.025, 0, 0);
      root.add(quad);
    } else {
      root.add(
        buildHollowRectTube(
          W1,
          D1,
          vcdDepth,
          hasFlange ? 30 : 0,
          outerMat,
          innerMat,
          flangeMat,
          edgeMat,
          wireframe
        )
      );

      const bladeCount = Math.max(2, Math.min(6, Math.round(D1 / 0.125)));
      const bladeH = (D1 * 0.92) / bladeCount;
      const bladeMat = new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        metalness: 0.25,
        roughness: 0.38,
        wireframe,
        side: THREE.DoubleSide,
      });
      for (let i = 0; i < bladeCount; i++) {
        const py = -D1 * 0.5 + ((i + 0.5) / bladeCount) * D1;
        const bGeo = new THREE.PlaneGeometry(W1 * 0.95, bladeH);
        const bMesh = new THREE.Mesh(bGeo, bladeMat);
        bMesh.position.set(0, py, 0);
        bMesh.rotation.x = isParallel ? 0.52 : i % 2 === 0 ? 0.52 : -0.52;
        root.add(bMesh);
        const bEdge = new THREE.LineSegments(new THREE.EdgesGeometry(bGeo), edgeMat);
        bEdge.position.copy(bMesh.position);
        bEdge.rotation.copy(bMesh.rotation);
        root.add(bEdge);
      }

      // External Quadrant / Actuator Bracket on +X wall
      const actGeo = new THREE.BoxGeometry(0.048, Math.min(D1 * 0.55, 0.14), 0.09);
      const act = new THREE.Mesh(actGeo, seamMat);
      act.position.set(W1 * 0.5 + 0.024, 0, 0);
      root.add(act);
      const actEdge = new THREE.LineSegments(new THREE.EdgesGeometry(actGeo), edgeMat);
      actEdge.position.copy(act.position);
      root.add(actEdge);
    }
  } else if (libRole === 'hood_island' || libRole === 'hood_wall') {
    const isIsland = libRole === 'hood_island';
    const hoodLen = Math.max(0.4, Number(specs.length_mm || item.width1) * S);
    const hoodWid = Math.max(0.4, Number(specs.width_mm || item.depth1) * S);
    const frontH = Math.max(
      0.2,
      Number((isIsland ? specs.height_mm : specs.front_height_mm) || item.lengthOrRadius) * S
    );
    const rearH = Math.max(
      0.2,
      Number((isIsland ? specs.height_mm : specs.rear_height_mm) || item.lengthOrRadius) * S
    );
    const maxH = Math.max(frontH, rearH);
    const spigot = parseSizePairMm(String(specs.exhaust_spigot_size ?? '500x350'), 500, 350);
    const spW = spigot.w * S;
    const spD = spigot.h * S;

    const hoodAlign = String(specs.hood_alignment ?? 'Centered');
    const isLeftFlat = hoodAlign === 'Left Side Flat' || hoodAlign === 'Side Flat (Left)';
    const isRightFlat = hoodAlign === 'Right Side Flat' || hoodAlign === 'Side Flat (Right)';
    const isFrontFlat = isIsland && hoodAlign === 'Side Flat (Front)';
    const isRearFlat = isIsland && hoodAlign === 'Side Flat (Rear)';

    const crownL = Math.min(hoodLen, Math.max(hoodLen * 0.65, spW + 0.16));
    const crownW = Math.min(hoodWid, Math.max(hoodWid * 0.55, spD + 0.14));
    const xBase0 = -hoodLen * 0.5;
    const zBase0 = -hoodWid * 0.5;
    const xTop0 = isLeftFlat
      ? xBase0
      : isRightFlat
        ? xBase0 + (hoodLen - crownL)
        : xBase0 + (hoodLen - crownL) * 0.5;
    const zTop0 = isIsland
      ? isFrontFlat
        ? zBase0 + (hoodWid - crownW)
        : isRearFlat
          ? zBase0
          : zBase0 + (hoodWid - crownW) * 0.5
      : zBase0; // Wall hood rear (-Z) stays flush flat at wall

    const bottomRing: THREE.Vector3[] = [
      new THREE.Vector3(xBase0, -maxH * 0.5, zBase0),
      new THREE.Vector3(xBase0 + hoodLen, -maxH * 0.5, zBase0),
      new THREE.Vector3(xBase0 + hoodLen, -maxH * 0.5, zBase0 + hoodWid),
      new THREE.Vector3(xBase0, -maxH * 0.5, zBase0 + hoodWid),
    ];
    const topRing: THREE.Vector3[] = [
      new THREE.Vector3(xTop0, -maxH * 0.5 + rearH, zTop0),
      new THREE.Vector3(xTop0 + crownL, -maxH * 0.5 + rearH, zTop0),
      new THREE.Vector3(xTop0 + crownL, -maxH * 0.5 + frontH, zTop0 + crownW),
      new THREE.Vector3(xTop0, -maxH * 0.5 + frontH, zTop0 + crownW),
    ];

    // Hollow canopy walls (open bottom so internal baffle filters show cleanly)
    root.add(buildLoftedQuadRing(bottomRing, topRing, outerMat, innerMat, edgeMat, wireframe));

    // SOLID PLAIN TOP DECK (NO OPENING CUTOUT!)
    const capGeo = new THREE.BufferGeometry();
    const capPositions = new Float32Array([
      topRing[0].x, topRing[0].y, topRing[0].z,
      topRing[1].x, topRing[1].y, topRing[1].z,
      topRing[2].x, topRing[2].y, topRing[2].z,
      topRing[3].x, topRing[3].y, topRing[3].z,
    ]);
    capGeo.setAttribute('position', new THREE.BufferAttribute(capPositions, 3));
    capGeo.setIndex([0, 2, 1, 0, 3, 2]);
    capGeo.computeVertexNormals();
    const plainTopMat = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      metalness: 0.2,
      roughness: 0.4,
      wireframe,
      side: THREE.DoubleSide,
    });
    root.add(new THREE.Mesh(capGeo, plainTopMat));
    root.add(new THREE.LineSegments(new THREE.EdgesGeometry(capGeo, 20), edgeMat));

    // Internal angled grease baffle filter bank visible from below/front
    const filterQty = Math.max(1, Number(specs.baffle_filter_qty ?? 4));
    const bankGeo = new THREE.BoxGeometry(hoodLen * 0.86, Math.min(0.24, frontH * 0.45), 0.04);
    const bankMesh = new THREE.Mesh(bankGeo, seamMat);
    bankMesh.position.set(0, -maxH * 0.5 + maxH * 0.28, isIsland ? 0 : -hoodWid * 0.16);
    bankMesh.rotation.x = 0.58;
    root.add(bankMesh);

    if (showSeamsAndFlanges && filterQty > 1) {
      for (let f = 1; f < Math.min(8, filterQty); f++) {
        const fx = -hoodLen * 0.43 + (f / Math.min(8, filterQty)) * (hoodLen * 0.86);
        const div = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.2, 0.045), flangeMat);
        div.position.set(fx, bankMesh.position.y, bankMesh.position.z);
        div.rotation.x = 0.58;
        root.add(div);
      }
    }

    if (specs.makeup_air_plenum) {
      const muaGeo = new THREE.BoxGeometry(hoodLen, 0.09, 0.1);
      const mua = new THREE.Mesh(muaGeo, flangeMat);
      mua.position.set(0, -maxH * 0.5 + frontH * 0.55, zBase0 + hoodWid - 0.04);
      root.add(mua);
    }
  } else if (libRole === 'filter_box') {
    const boxL = Math.min(2.0, Math.max(0.18, LR));
    root.add(
      buildHollowRectTube(
        W1,
        D1,
        boxL,
        hasFlange ? 35 : 0,
        outerMat,
        innerMat,
        flangeMat,
        edgeMat,
        wireframe
      )
    );
    // Internal slanted filter bank frame
    const fQty = Math.max(1, Number(specs.filter_qty ?? 2));
    const mediaGeo = new THREE.BoxGeometry(W1 * 0.92, D1 * 0.86, 0.045);
    const media = new THREE.Mesh(mediaGeo, seamMat);
    media.rotation.y = 0.35;
    root.add(media);
    if (fQty > 1) {
      for (let k = 1; k < Math.min(5, fQty); k++) {
        const mx = -W1 * 0.46 + (k / Math.min(5, fQty)) * (W1 * 0.92);
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, D1 * 0.86, 0.05), flangeMat);
        bar.position.set(mx * Math.cos(0.35), 0, -mx * Math.sin(0.35));
        bar.rotation.y = 0.35;
        root.add(bar);
      }
    }

    // Highlighted service access door frame on Left / Right / Bottom
    const access = String(specs.access_side ?? 'Right');
    const doorW = access === 'Bottom' ? W1 * 0.72 : boxL * 0.72;
    const doorH = access === 'Bottom' ? boxL * 0.72 : D1 * 0.76;
    const doorGeo = new THREE.BoxGeometry(
      access === 'Bottom' ? doorW : 0.014,
      access === 'Bottom' ? 0.014 : doorH,
      access === 'Bottom' ? doorH : doorW
    );
    const door = new THREE.Mesh(doorGeo, flangeMat);
    if (access === 'Left') {
      door.position.set(-W1 * 0.5 - 0.008, 0, 0);
    } else if (access === 'Bottom') {
      door.position.set(0, -D1 * 0.5 - 0.008, 0);
    } else {
      door.position.set(W1 * 0.5 + 0.008, 0, 0);
    }
    root.add(door);
    const doorEdge = new THREE.LineSegments(new THREE.EdgesGeometry(doorGeo), edgeMat);
    doorEdge.position.copy(door.position);
    root.add(doorEdge);
  } else if (libRole === 'gooseneck') {
    const isRound = specs.shape === 'Round';
    const gAngle = Math.min(180, Math.max(90, Number(specs.angle_deg ?? 180)));
    const theta = (gAngle * Math.PI) / 180;
    const throatR = Math.max(0.08, Number(specs.throat_radius_mm ?? 200) * S);
    const dropL = Math.max(0.1, Number(specs.drop_length_mm ?? 350) * S);

    if (isRound) {
      const r = W1 * 0.5;
      const centerR = throatR + r;
      const pts: THREE.Vector3[] = [new THREE.Vector3(centerR, -0.05, 0)];
      const steps = 16;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * theta;
        pts.push(new THREE.Vector3(centerR * Math.cos(a), centerR * Math.sin(a), 0));
      }
      const endX = centerR * Math.cos(theta) - Math.sin(theta) * dropL;
      const endY = centerR * Math.sin(theta) + Math.cos(theta) * dropL;
      pts.push(new THREE.Vector3(endX, endY, 0));
      const curve = new THREE.CatmullRomCurve3(pts);
      const tGeo = new THREE.TubeGeometry(curve, 28, r, 24, false);
      addShellGeometry(root, tGeo, outerMat, innerMat, wireframe);
    } else {
      const steps = 18;
      const rings: THREE.Vector3[][] = [];
      const hw = W1 * 0.5;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * theta;
        const cA = Math.cos(a);
        const sA = Math.sin(a);
        const rIn = throatR;
        const rOut = throatR + D1;
        rings.push([
          new THREE.Vector3(rIn * cA, rIn * sA, -hw),
          new THREE.Vector3(rOut * cA, rOut * sA, -hw),
          new THREE.Vector3(rOut * cA, rOut * sA, hw),
          new THREE.Vector3(rIn * cA, rIn * sA, hw),
        ]);
      }
      const endC = Math.cos(theta);
      const endS = Math.sin(theta);
      const dirX = -endS;
      const dirY = endC;
      const last = rings[rings.length - 1];
      rings.push(last.map((p) => new THREE.Vector3(p.x + dirX * dropL, p.y + dirY * dropL, p.z)));
      for (let i = 0; i < rings.length - 1; i++) {
        root.add(buildLoftedQuadRing(rings[i], rings[i + 1], outerMat, innerMat, edgeMat, wireframe));
      }
      if (hasFlange || specs.base_flange === 'Angle Iron Frame') {
        const baseF = buildHollowFlangeFrame(W1, D1, 0.035, 0.022, flangeMat, edgeMat);
        baseF.rotation.x = Math.PI / 2;
        baseF.rotation.z = Math.PI / 2;
        baseF.position.set(throatR + D1 * 0.5, 0, 0);
        root.add(baseF);
      }
    }
  } else if (ft === 'Straight Duct') {
    const displayLen = Math.min(2.4, Math.max(0.2, LR));
    root.add(
      buildHollowRectTube(
        W1,
        D1,
        displayLen,
        hasFlange ? 35 : 0,
        outerMat,
        innerMat,
        flangeMat,
        edgeMat,
        wireframe
      )
    );
    if (showSeamsAndFlanges) {
      // Corner longitudinal Pittsburgh lock seam bead
      const seamGeo = new THREE.BoxGeometry(0.016, 0.016, displayLen * 0.99);
      const seam = new THREE.Mesh(seamGeo, seamMat);
      seam.position.set(W1 * 0.5, D1 * 0.5, 0);
      root.add(seam);
    }
  } else if (ft === 'Radius Elbow' || ft === 'Radius Elbow 90°') {
    const R = Math.max(0.08, LR);
    const deg = Math.min(135, Math.max(15, item.angle || 90));
    const theta = (deg * Math.PI) / 180;
    const steps = 20;
    const rings: THREE.Vector3[][] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = t * theta;
      const w = W1 + (W2 - W1) * t;
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const rIn = R;
      const rOut = R + w;
      const hh = D1 * 0.5;
      rings.push([
        new THREE.Vector3(rIn * cosA, -hh, rIn * sinA),
        new THREE.Vector3(rOut * cosA, -hh, rOut * sinA),
        new THREE.Vector3(rOut * cosA, hh, rOut * sinA),
        new THREE.Vector3(rIn * cosA, hh, rIn * sinA),
      ]);
    }
    for (let i = 0; i < steps; i++) {
      root.add(buildLoftedQuadRing(rings[i], rings[i + 1], outerMat, innerMat, edgeMat, wireframe));
    }
    if (hasFlange) {
      const inCollar = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      inCollar.position.set(R + W1 * 0.5, 0, 0);
      root.add(inCollar);

      const outCollar = buildHollowFlangeFrame(W2, D1, flangeRim, 0.022, flangeMat, edgeMat);
      const midR = R + W2 * 0.5;
      outCollar.position.set(midR * Math.cos(theta), 0, midR * Math.sin(theta));
      outCollar.rotation.y = -theta;
      root.add(outCollar);
    }
  } else if (ft === 'Square Elbow') {
    const C = Math.max(0.06, LR);
    const hh = D1 * 0.5;
    const xOut = C + W2;
    const zOut = C + W1;

    // Open-ended hollow L-elbow shell: top & bottom L-plates + outer heel walls + inner throat walls
    const lShape = new THREE.Shape();
    lShape.moveTo(0, 0);
    lShape.lineTo(xOut, 0);
    lShape.lineTo(xOut, zOut);
    lShape.lineTo(C, zOut);
    lShape.lineTo(C, W1);
    lShape.lineTo(0, W1);
    lShape.closePath();

    const plateGeoTop = new THREE.ShapeGeometry(lShape);
    plateGeoTop.rotateX(Math.PI / 2);
    plateGeoTop.translate(0, hh, 0);

    const plateGeoBot = new THREE.ShapeGeometry(lShape);
    plateGeoBot.rotateX(Math.PI / 2);
    plateGeoBot.translate(0, -hh, 0);

    const doubleOuter = new THREE.MeshStandardMaterial({
      color: 0x60a5fa,
      metalness: 0.18,
      roughness: 0.42,
      wireframe,
      side: THREE.DoubleSide,
    });

    const elbowGroup = new THREE.Group();
    const topMesh = new THREE.Mesh(plateGeoTop, doubleOuter);
    const botMesh = new THREE.Mesh(plateGeoBot, doubleOuter);
    elbowGroup.add(topMesh, botMesh);
    elbowGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(plateGeoTop, 20), edgeMat));
    elbowGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(plateGeoBot, 20), edgeMat));

    // Add 4 vertical walls (leaving inlet at x=0 and outlet at z=zOut completely OPEN)
    const walls: { p1: [number, number]; p2: [number, number] }[] = [
      { p1: [0, 0], p2: [xOut, 0] }, // heel 1
      { p1: [xOut, 0], p2: [xOut, zOut] }, // heel 2
      { p1: [0, W1], p2: [C, W1] }, // throat 1
      { p1: [C, W1], p2: [C, zOut] }, // throat 2
    ];
    for (const w of walls) {
      const dx = w.p2[0] - w.p1[0];
      const dz = w.p2[1] - w.p1[1];
      const len = Math.hypot(dx, dz);
      const wallGeo = new THREE.PlaneGeometry(len, D1);
      const wallMesh = new THREE.Mesh(wallGeo, doubleOuter);
      wallMesh.position.set((w.p1[0] + w.p2[0]) / 2, 0, (w.p1[1] + w.p2[1]) / 2);
      wallMesh.rotation.y = -Math.atan2(dz, dx);
      elbowGroup.add(wallMesh);
      const wallEdge = new THREE.LineSegments(new THREE.EdgesGeometry(wallGeo), edgeMat);
      wallEdge.position.copy(wallMesh.position);
      wallEdge.rotation.copy(wallMesh.rotation);
      elbowGroup.add(wallEdge);
    }

    if (showSeamsAndFlanges) {
      // Curved turning vane track visible right inside the open elbow throat/heel diagonal
      const vaneLen = Math.hypot(W1, W2) * 0.85;
      const vaneGeo = new THREE.BoxGeometry(0.012, D1 * 0.94, vaneLen);
      const vane = new THREE.Mesh(vaneGeo, seamMat);
      vane.position.set(C + W2 * 0.5, 0, W1 * 0.5 + C * 0.5);
      vane.rotation.y = Math.PI / 4;
      elbowGroup.add(vane);
    }

    if (hasFlange) {
      const inFrame = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      inFrame.rotation.y = Math.PI / 2;
      inFrame.position.set(0, 0, W1 * 0.5);
      elbowGroup.add(inFrame);

      const outFrame = buildHollowFlangeFrame(W2, D1, flangeRim, 0.022, flangeMat, edgeMat);
      outFrame.position.set(C + W2 * 0.5, 0, zOut);
      elbowGroup.add(outFrame);
    }

    elbowGroup.position.set(-xOut * 0.5, 0, -zOut * 0.5);
    root.add(elbowGroup);
  } else if (ft === 'Square-to-Round') {
    const segs = 24;
    const rad = W2 * 0.5;
    const ringA: THREE.Vector3[] = [];
    const ringB: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const t = i / segs;
      const a = t * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const scale = Math.max(Math.abs(ca), Math.abs(sa), 0.001);
      ringA.push(new THREE.Vector3((ca / scale) * (W1 * 0.5), (sa / scale) * (D1 * 0.5), -LR * 0.5));
      ringB.push(new THREE.Vector3(rad * ca, rad * sa, LR * 0.5));
    }
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    if (hasFlange) {
      const sqFlange = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      sqFlange.position.z = -LR * 0.5;
      root.add(sqFlange);
    }
    const collarGeo = new THREE.CylinderGeometry(rad, rad, 0.055, 24, 1, true);
    collarGeo.rotateX(Math.PI / 2);
    const collarGroup = new THREE.Group();
    addShellGeometry(collarGroup, collarGeo, seamMat, innerMat, wireframe);
    collarGroup.position.z = LR * 0.5 + 0.027;
    root.add(collarGroup);
  } else if (ft === 'Concentric Reducer' || ft === 'Eccentric Reducer') {
    const pos = resolveReducerPositions(item, ft === 'Eccentric Reducer');
    const c1X = (pos.b1L + item.width1 * 0.5 - pos.maxW * 0.5) * S;
    const c1Y = (pos.b1B + item.depth1 * 0.5 - pos.maxD * 0.5) * S;
    const c2X = (pos.b2L + (item.width2 || item.width1) * 0.5 - pos.maxW * 0.5) * S;
    const c2Y = (pos.b2B + (item.depth2 || item.depth1) * 0.5 - pos.maxD * 0.5) * S;
    const ringA = makeRectLoop(c1X, c1Y, -LR * 0.5, W1, D1);
    const ringB = makeRectLoop(c2X, c2Y, LR * 0.5, W2, D2);
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    if (hasFlange) {
      const f1 = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      f1.position.set(c1X, c1Y, -LR * 0.5);
      const f2 = buildHollowFlangeFrame(W2, D2, flangeRim, 0.022, flangeMat, edgeMat);
      f2.position.set(c2X, c2Y, LR * 0.5);
      root.add(f1, f2);
    }
  } else if (ft === 'Offset') {
    const shiftMm = resolveOffsetDimensionMm(item, defaultOffsetMm);
    const shift = shiftMm * S;
    const isVert = item.offsetDirection === 'vertical';
    const ringA = makeRectLoop(0, 0, -LR * 0.5, W1, D1);
    const ringB = makeRectLoop(isVert ? 0 : shift, isVert ? shift : 0, LR * 0.5, W2, D2);
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    const c1 = buildHollowRectTube(
      W1,
      D1,
      0.06,
      hasFlange ? 25 : 0,
      outerMat,
      innerMat,
      flangeMat,
      edgeMat,
      wireframe
    );
    c1.position.set(0, 0, -LR * 0.5 - 0.03);
    const c2 = buildHollowRectTube(
      W2,
      D2,
      0.06,
      hasFlange ? 25 : 0,
      outerMat,
      innerMat,
      flangeMat,
      edgeMat,
      wireframe
    );
    c2.position.set(isVert ? 0 : shift, isVert ? shift : 0, LR * 0.5 + 0.03);
    root.add(c1, c2);
  } else if (ft === 'Branch / Shoe') {
    const shoeLen = Math.min(1.0, Math.max(0.12, LR));
    const tapRad = (Math.min(85, Math.max(35, item.angle || 45)) * Math.PI) / 180;
    const bevelX = tapRad < 1.45 ? Math.min(W1 * 0.4, 0.14) : 0;
    const ringA = makeRectLoop(-bevelX * 0.5, 0, -shoeLen * 0.5, W1 + bevelX, D1);
    const ringB = makeRectLoop(0, 0, shoeLen * 0.5, W1, D1);
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    const shoeFlange = buildHollowFlangeFrame(W1 + bevelX, D1, 0.025, 0.018, flangeMat, edgeMat);
    shoeFlange.position.set(-bevelX * 0.5, 0, -shoeLen * 0.5);
    root.add(shoeFlange);
    if (hasFlange) {
      const topFlange = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      topFlange.position.z = shoeLen * 0.5;
      root.add(topFlange);
    }
  } else if (ft === 'End Cap') {
    const hem = Math.max(0.03, LR);
    // Open front collar + closed rear cap plate so you see inside the cap pan
    const sleeve = buildHollowRectTube(
      W1,
      D1,
      hem,
      0,
      outerMat,
      innerMat,
      flangeMat,
      edgeMat,
      wireframe
    );
    root.add(sleeve);
    const backGeo = new THREE.PlaneGeometry(W1, D1);
    const backMat = new THREE.MeshStandardMaterial({
      color: 0x4e91ec,
      metalness: 0.18,
      roughness: 0.45,
      wireframe,
      side: THREE.DoubleSide,
    });
    const backPlate = new THREE.Mesh(backGeo, backMat);
    backPlate.position.z = -hem * 0.5;
    root.add(backPlate);
  } else if (ft === 'Round Straight') {
    const rad = W1 * 0.5;
    const displayLen = Math.min(2.4, Math.max(0.15, LR));
    const geo = new THREE.CylinderGeometry(rad, rad, displayLen, 32, 1, true);
    geo.rotateX(Math.PI / 2);
    addShellGeometry(root, geo, outerMat, innerMat, wireframe);

    if (showSeamsAndFlanges) {
      const numRings = Math.max(2, Math.floor(displayLen / 0.18));
      for (let i = 0; i <= numRings; i++) {
        const ringGeo = new THREE.TorusGeometry(rad + 0.004, 0.005, 6, 32);
        const ring = new THREE.Mesh(ringGeo, seamMat);
        ring.position.z = -displayLen * 0.5 + (i / numRings) * displayLen;
        root.add(ring);
      }
    }
  } else if (ft === 'Round Elbow') {
    const rad = W1 * 0.5;
    const deg = Math.min(120, Math.max(15, item.angle || 90));
    const theta = (deg * Math.PI) / 180;
    const centerR = Math.max(W1 * 0.75, LR);
    const gores = Math.max(3, Math.min(7, Math.round(item.goreCount || (deg <= 50 ? 3 : 5))));

    const stepsPerSeg = 20;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= gores * 2; i++) {
      const a = (i / (gores * 2)) * theta;
      pts.push(new THREE.Vector3(centerR * Math.cos(a), 0, centerR * Math.sin(a)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, stepsPerSeg, rad, 24, false);
    addShellGeometry(root, tubeGeo, outerMat, innerMat, wireframe);

    if (showSeamsAndFlanges) {
      for (let g = 0; g <= gores; g++) {
        const a = (g / gores) * theta;
        const seamRing = new THREE.Mesh(
          new THREE.TorusGeometry(rad + 0.005, g === 0 || g === gores ? 0.007 : 0.005, 6, 28),
          g === 0 || g === gores ? flangeMat : seamMat
        );
        seamRing.position.set(centerR * Math.cos(a), 0, centerR * Math.sin(a));
        seamRing.rotation.y = Math.PI / 2 - a;
        root.add(seamRing);
      }
    }
  } else if (ft === 'Round Reducer') {
    const r1 = W1 * 0.5;
    const r2 = W2 * 0.5;
    const coneLen = Math.max(0.1, LR);
    const isSideFlat = Boolean(item.eccentricAlign && item.eccentricAlign !== 'centered');
    const eccY = isSideFlat ? -(r1 - r2) : 0;
    const segs = 28;
    const ringA: THREE.Vector3[] = [];
    const ringB: THREE.Vector3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      ringA.push(new THREE.Vector3(r1 * Math.cos(a), r1 * Math.sin(a), -coneLen * 0.5));
      ringB.push(new THREE.Vector3(r2 * Math.cos(a), eccY + r2 * Math.sin(a), coneLen * 0.5));
    }
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    if (showSeamsAndFlanges) {
      const c1 = new THREE.Mesh(new THREE.TorusGeometry(r1 + 0.004, 0.006, 6, 28), seamMat);
      c1.position.z = -coneLen * 0.5;
      const c2 = new THREE.Mesh(new THREE.TorusGeometry(r2 + 0.004, 0.006, 6, 28), seamMat);
      c2.position.set(0, eccY, coneLen * 0.5);
      root.add(c1, c2);
    }
  } else if (ft === 'Round Tee / Lateral') {
    const r1 = W1 * 0.5;
    const r2 = Math.min(r1 * 0.95, W2 * 0.5);
    const mainLen = Math.max(W2 + 0.15, LR);
    const tapRad = (Math.min(90, Math.max(30, item.angle || 90)) * Math.PI) / 180;

    const mainGeo = new THREE.CylinderGeometry(r1, r1, mainLen, 28, 1, true);
    mainGeo.rotateZ(Math.PI / 2);
    addShellGeometry(root, mainGeo, outerMat, innerMat, wireframe);

    const branchLen = Math.max(0.18, r1 + W2 * 0.6);
    const brGeo = new THREE.CylinderGeometry(r2, r2, branchLen, 24, 1, true);
    const branchGroup = new THREE.Group();
    addShellGeometry(branchGroup, brGeo, outerMat, innerMat, wireframe);
    const dirX = Math.cos(tapRad);
    const dirY = Math.sin(tapRad);
    branchGroup.position.set(dirX * (branchLen * 0.5), dirY * (branchLen * 0.5), 0);
    branchGroup.rotation.z = tapRad - Math.PI / 2;
    root.add(branchGroup);

    if (showSeamsAndFlanges) {
      const collarRing = new THREE.Mesh(new THREE.TorusGeometry(r2 + 0.004, 0.006, 6, 24), seamMat);
      collarRing.position.set(dirX * r1, dirY * r1, 0);
      collarRing.rotation.x = Math.PI / 2;
      collarRing.rotation.y = tapRad - Math.PI / 2;
      root.add(collarRing);
    }
  } else if (ft === 'Round Saddle Tap') {
    const r1 = W1 * 0.5;
    const r2 = Math.min(r1 * 0.95, W2 * 0.5);
    const tapLen = Math.max(0.12, LR);
    const tapRad = (Math.min(90, Math.max(30, item.angle || 90)) * Math.PI) / 180;

    // Translucent ghost main trunk for visual context
    const ghostMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.28,
      roughness: 0.6,
      side: THREE.DoubleSide,
    });
    const ghostMain = new THREE.Mesh(new THREE.CylinderGeometry(r1, r1, W1 * 1.4, 24, 1, true), ghostMat);
    ghostMain.rotation.z = Math.PI / 2;
    root.add(ghostMain);

    const brGeo = new THREE.CylinderGeometry(r2, r2, tapLen, 24, 1, true);
    const brGroup = new THREE.Group();
    addShellGeometry(brGroup, brGeo, outerMat, innerMat, wireframe);
    const dirX = Math.cos(tapRad);
    const dirY = Math.sin(tapRad);
    brGroup.position.set(dirX * (r1 + tapLen * 0.4), dirY * (r1 + tapLen * 0.4), 0);
    brGroup.rotation.z = tapRad - Math.PI / 2;
    root.add(brGroup);

    const saddleRim = new THREE.Mesh(new THREE.TorusGeometry(r2 + 0.012, 0.007, 6, 24), seamMat);
    saddleRim.position.set(dirX * r1, dirY * r1, 0);
    saddleRim.rotation.x = Math.PI / 2;
    root.add(saddleRim);
  } else if (ft === 'Round End Cap') {
    const r = W1 * 0.5;
    const skirt = Math.max(0.03, LR);
    const geo = new THREE.CylinderGeometry(r, r, skirt, 32, 1, true);
    geo.rotateX(Math.PI / 2);
    addShellGeometry(root, geo, outerMat, innerMat, wireframe);
    const discGeo = new THREE.CircleGeometry(r, 32);
    const discMat = new THREE.MeshStandardMaterial({
      color: 0x4e91ec,
      metalness: 0.18,
      roughness: 0.45,
      wireframe,
      side: THREE.DoubleSide,
    });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.z = -skirt * 0.5;
    root.add(disc);
    if (showSeamsAndFlanges) {
      const bead = new THREE.Mesh(new THREE.TorusGeometry(r + 0.005, 0.006, 8, 32), seamMat);
      bead.position.z = skirt * 0.45;
      root.add(bead);
    }
  } else if (ft === 'Custom DXF') {
    const depth3D = Math.min(1.4, Math.max(0.08, LR));
    if (item.customData && item.customData.outerContour.length >= 3) {
      const scaled = scaleCustomPartGeometry(item.customData, item.width1, item.depth1);
      const cx = scaled.bboxWidth * 0.5;
      const cy = scaled.bboxHeight * 0.5;
      // Simplify slightly if huge polygon so WebGL stays super responsive
      const srcPts = scaled.outerContour;
      const stride = srcPts.length > 96 ? Math.ceil(srcPts.length / 96) : 1;
      const sampled = srcPts.filter((_, idx) => idx % stride === 0);
      const ringA = sampled.map(
        (p) => new THREE.Vector3((p.x - cx) * S, (cy - p.y) * S, -depth3D * 0.5)
      );
      const ringB = sampled.map(
        (p) => new THREE.Vector3((p.x - cx) * S, (cy - p.y) * S, depth3D * 0.5)
      );
      root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));

      if (showSeamsAndFlanges && scaled.bendLines.length > 0) {
        const bendPts: number[] = [];
        for (const bl of scaled.bendLines) {
          bendPts.push(
            (bl.p1.x - cx) * S,
            (cy - bl.p1.y) * S,
            depth3D * 0.5 + 0.003,
            (bl.p2.x - cx) * S,
            (cy - bl.p2.y) * S,
            depth3D * 0.5 + 0.003
          );
        }
        const bGeo = new THREE.BufferGeometry();
        bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bendPts, 3));
        root.add(new THREE.LineSegments(bGeo, new THREE.LineBasicMaterial({ color: 0xd97706 })));
      }
    } else {
      root.add(
        buildHollowRectTube(
          W1,
          D1,
          depth3D,
          hasFlange ? 35 : 0,
          outerMat,
          innerMat,
          flangeMat,
          edgeMat,
          wireframe
        )
      );
    }
  }

  // Center entire generated geometry cleanly around origin (0, 0, 0)
  const box = new THREE.Box3().setFromObject(root);
  const center = new THREE.Vector3();
  box.getCenter(center);
  root.position.sub(center);

  const wrapper = new THREE.Group();
  wrapper.add(root);
  return wrapper;
}

export const Duct3DPreview: React.FC<Duct3DPreviewProps> = ({
  item,
  settings,
  compact = false,
  fillHeight = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewLayout, setViewLayout] = useState<'quad' | '3d'>('quad');
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showSeams, setShowSeams] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [manualHeightPx, setManualHeightPx] = useState<number | null>(null);
  const [isResizingHeight, setIsResizingHeight] = useState<boolean>(false);
  const [viewportDims, setViewportDims] = useState<{ w: number; h: number }>({ w: 480, h: 320 });

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const ductGroupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const bboxRef = useRef<THREE.Box3 | null>(null);
  const userInteractedRef = useRef<boolean>(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const resetViewRef = useRef<() => void>(() => {});

  // Esc exits expanded Geometry Preview
  useEffect(() => {
    if (!isExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isExpanded]);

  // Vertical drag resize for standalone (non-fillHeight) Geometry Preview
  const dragStartRef = useRef<{ y: number; h: number }>({ y: 0, h: 420 });
  useEffect(() => {
    if (!isResizingHeight) return;
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    const onMove = (e: MouseEvent) => {
      const nextH = Math.round(
        Math.max(220, Math.min(920, dragStartRef.current.h + (e.clientY - dragStartRef.current.y)))
      );
      setManualHeightPx(nextH);
    };
    const onUp = () => setIsResizingHeight(false);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isResizingHeight]);

  // Exact FOV + aspect-ratio bounding-box framing so resizing never clips any duct detail
  const fitBoxToCamera = (
    box: THREE.Box3,
    camera: THREE.PerspectiveCamera,
    controls: OrbitControls,
    preserveDir = false
  ) => {
    const viewDir =
      preserveDir && camera.position.lengthSq() > 0.0001
        ? camera.position.clone().sub(controls.target).normalize()
        : new THREE.Vector3(0.88, 0.56, 0.96).normalize();
    const worldUp = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3().crossVectors(worldUp, viewDir);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    right.normalize();
    const up = new THREE.Vector3().crossVectors(viewDir, right).normalize();

    const corners = [
      new THREE.Vector3(box.min.x, box.min.y, box.min.z),
      new THREE.Vector3(box.min.x, box.min.y, box.max.z),
      new THREE.Vector3(box.min.x, box.max.y, box.min.z),
      new THREE.Vector3(box.min.x, box.max.y, box.max.z),
      new THREE.Vector3(box.max.x, box.min.y, box.min.z),
      new THREE.Vector3(box.max.x, box.min.y, box.max.z),
      new THREE.Vector3(box.max.x, box.max.y, box.min.z),
      new THREE.Vector3(box.max.x, box.max.y, box.max.z),
    ];

    let maxR = 0.05;
    let maxU = 0.05;
    let maxF = 0.05;
    for (const c of corners) {
      maxR = Math.max(maxR, Math.abs(c.dot(right)));
      maxU = Math.max(maxU, Math.abs(c.dot(up)));
      maxF = Math.max(maxF, Math.abs(c.dot(viewDir)));
    }

    const vFov = (camera.fov * Math.PI) / 180;
    const halfTanV = Math.max(0.05, Math.tan(vFov / 2));
    const aspect = Math.max(0.35, camera.aspect || 1);
    const halfTanH = halfTanV * aspect;

    const dist = Math.max(maxU / halfTanV, maxR / halfTanH) * 1.24 + maxF;
    camera.position.copy(viewDir.multiplyScalar(dist));
    controls.target.set(0, 0, 0);
    controls.update();
    requestRenderRef.current();
  };

  const itemSummary = useMemo(() => {
    if (!item) return null;
    return summarizeDuctItem(item, settings);
  }, [item, settings]);

  const specEntry = useMemo(
    () => (item ? getFittingCatalogEntry(item.fittingType) : null),
    [item]
  );

  // Initialize Three.js WebGL Viewport once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#d2dae3');
    sceneRef.current = scene;

    const width = Math.max(260, el.clientWidth);
    const height = Math.max(220, el.clientHeight);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.02, 40);
    camera.position.set(1.1, 0.78, 1.3);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    el.innerHTML = '';
    el.appendChild(renderer.domElement);

    // Subtle studio reflection environment for hardware WebGL
    let pmrem: THREE.PMREMGenerator | null = null;
    let envTarget: THREE.WebGLRenderTarget | null = null;
    if (!isSoftwareGl) {
      pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTarget = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.55;
      roomEnv.dispose();
    }

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.95);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.65);
    keyLight.position.set(4, 6, 5);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.95);
    fillLight.position.set(-5, 3, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
    rimLight.position.set(-3, -4, -4);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(3.4, 16, 0x94a3b8, 0xcbd5e1);
    grid.position.y = -0.55;
    scene.add(grid);
    gridRef.current = grid;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = true;
    controls.minDistance = 0.35;
    controls.maxDistance = 8.0;
    controlsRef.current = controls;

    let rafId = 0;
    let needsRender = true;

    const renderNow = () => {
      rafId = 0;
      if (!needsRender || !renderer) return;
      needsRender = false;
      controls.update();
      renderer.render(scene, camera);
      if (isSoftwareGl && needsRender) {
        rafId = requestAnimationFrame(renderNow);
      }
    };

    const requestRender = () => {
      needsRender = true;
      if (!rafId) {
        rafId = requestAnimationFrame(renderNow);
      }
    };
    requestRenderRef.current = requestRender;

    const onControlsStart = () => {
      userInteractedRef.current = true;
    };
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', onControlsStart);

    let resizeRafId = 0;
    let lastW = width;
    let lastH = height;

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !renderer) return;
      const rawW = entry.contentRect.width;
      const rawH = entry.contentRect.height;
      if (rawW < 10 || rawH < 10) return;
      const nw = Math.round(rawW);
      const nh = Math.round(rawH);
      if (nw === lastW && nh === lastH) return;
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (!renderer) return;
        lastW = nw;
        lastH = nh;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh, false);
        setViewportDims({ w: nw, h: nh });
        if (!userInteractedRef.current && bboxRef.current) {
          fitBoxToCamera(bboxRef.current, camera, controls, false);
        } else {
          requestRender();
        }
      });
    });
    ro.observe(el);

    requestRender();

    return () => {
      ro.disconnect();
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      if (rafId) cancelAnimationFrame(rafId);
      controls.removeEventListener('change', requestRender);
      controls.removeEventListener('start', onControlsStart);
      controls.dispose();
      if (ductGroupRef.current) {
        disposeObjectTree(ductGroupRef.current);
        scene.remove(ductGroupRef.current);
      }
      grid.geometry.dispose();
      if (Array.isArray(grid.material)) {
        grid.material.forEach((m) => m.dispose());
      } else {
        grid.material.dispose();
      }
      envTarget?.dispose();
      pmrem?.dispose();
      renderer?.dispose();
    };
  }, []);

  // Rebuild 3D geometry & auto-frame camera whenever item or display flags change
  useEffect(() => {
    const scene = sceneRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const grid = gridRef.current;
    if (!scene || !camera || !controls) return;

    if (ductGroupRef.current) {
      disposeObjectTree(ductGroupRef.current);
      scene.remove(ductGroupRef.current);
      ductGroupRef.current = null;
    }

    if (!item) {
      requestRenderRef.current();
      return;
    }

    const meshGroup = buildDuctCompositeMesh(
      item,
      wireframe,
      showSeams,
      settings.fittingDefaults?.offsetDefaultMm ?? 250
    );
    scene.add(meshGroup);
    ductGroupRef.current = meshGroup;

    const box = new THREE.Box3().setFromObject(meshGroup);
    bboxRef.current = box;
    userInteractedRef.current = false;

    if (grid) {
      grid.visible = showGrid;
      grid.position.y = box.min.y - 0.08;
    }

    const fitCamera = () => {
      userInteractedRef.current = false;
      fitBoxToCamera(box, camera, controls, false);
    };
    resetViewRef.current = fitCamera;
    fitCamera();
  }, [item, wireframe, showSeams, showGrid, settings.fittingDefaults?.offsetDefaultMm]);

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
      requestRenderRef.current();
    }
  }, [showGrid]);

  if (!item) {
    return (
      <div className="flex items-center justify-center h-64 bg-[#d2dae3] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-400">
        Select or add a duct item to inspect its 3D geometry.
      </div>
    );
  }

  const ft = normalizeFittingType(item.fittingType);
  const libRole = detectLibRole(item);
  const roleLabelMap: Record<Exclude<LibPreviewRole, null>, string> = {
    vav: 'VAV Terminal Box',
    vcd: 'Volume Control Damper (VCD)',
    hood_island: 'Kitchen Hood — Island (Plain Top)',
    hood_wall: 'Kitchen Hood — Wall Mounted (Plain Top)',
    filter_box: 'Filter Box Assembly',
    gooseneck: 'Gooseneck Duct',
  };
  const displayTitle = libRole
    ? roleLabelMap[libRole]
    : ft === 'Custom DXF' && item.customData?.name
      ? `${ft} (${item.customData.name})`
      : ft;

  const vavDims =
    libRole === 'vav' ? computeVavBoxDimensions(item.custom_specs ?? {}) : null;
  const isHoodRole = libRole === 'hood_island' || libRole === 'hood_wall';
  const hoodAlign = isHoodRole
    ? resolveHoodEccentricAlign(
        String(item.custom_specs?.hood_alignment ?? 'Centered'),
        libRole === 'hood_island'
      )
    : null;

  return (
    <div
      className={
        isExpanded
          ? 'fixed inset-3 z-50 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl shadow-2xl overflow-hidden flex flex-col'
          : `bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col ${
              fillHeight ? 'h-full min-h-[180px]' : ''
            }`
      }
    >
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Box className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
              Geometry Preview — #{item.itemNo} {displayTitle}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
              {item.tagSystem} · {item.gauge} · {item.flangeType}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* CAMduct 4-View vs Full 3D Toggle */}
          <div className="inline-flex items-center p-0.5 rounded bg-slate-200/80 dark:bg-slate-800 border border-slate-300/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewLayout('quad')}
              title="Autodesk CAMduct 4-section quad viewport"
              className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                viewLayout === 'quad'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              <Columns2 className="w-3 h-3" />
              4-View
            </button>
            <button
              type="button"
              onClick={() => setViewLayout('3d')}
              title="Expand Isometric 3D viewport"
              className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors ${
                viewLayout === '3d'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              3D
            </button>
          </div>

          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            title="Toggle wireframe mesh"
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
              wireframe
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-3 h-3" />
            Wire
          </button>
          <button
            type="button"
            onClick={() => setShowSeams((s) => !s)}
            title="Toggle flanges & seams"
            className={`px-2 py-1 text-[11px] font-medium rounded border transition-colors ${
              showSeams
                ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
            }`}
          >
            Seams
          </button>
          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            title="Toggle floor grid"
            className={`p-1 rounded border transition-colors ${
              showGrid
                ? 'bg-slate-900 dark:bg-slate-800 text-white border-slate-700'
                : 'bg-white dark:bg-slate-900 text-slate-500 border-slate-300 dark:border-slate-700'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => resetViewRef.current()}
            title="Fit duct to viewport and reset camera orbit"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Fit
          </button>
          <button
            type="button"
            onClick={() => setIsExpanded((v) => !v)}
            title={isExpanded ? 'Exit full-screen preview (Esc)' : 'Expand Geometry Preview full screen'}
            aria-label={isExpanded ? 'Exit full-screen preview' : 'Expand Geometry Preview'}
            className="inline-flex items-center justify-center p-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {isExpanded ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* 4-Section CAMduct Quad Grid (keeps 3D canvas always mounted for smooth toggle) */}
      <div
        style={
          !isExpanded && !fillHeight && manualHeightPx !== null
            ? { height: `${manualHeightPx}px` }
            : undefined
        }
        className={
          viewLayout === 'quad'
            ? `grid grid-cols-1 md:grid-cols-2 grid-rows-2 gap-px bg-slate-300 dark:bg-slate-700 ${
                isExpanded || fillHeight
                  ? 'flex-1 min-h-0'
                  : manualHeightPx !== null
                    ? ''
                    : compact
                      ? 'h-[380px]'
                      : 'h-[470px]'
              }`
            : `relative bg-[#d2dae3] ${
                isExpanded || fillHeight
                  ? 'flex-1 min-h-0'
                  : manualHeightPx !== null
                    ? ''
                    : compact
                      ? 'h-72'
                      : 'h-96'
              }`
        }
      >
        {/* Q1 Top-Left: TOP / PLAN Orthographic */}
        <div className={viewLayout === 'quad' ? 'min-h-0 h-full overflow-hidden' : 'hidden'}>
          <DuctOrthoViews item={item} settings={settings} view="top" showSeams={showSeams} />
        </div>

        {/* Q2 Top-Right (or Full in 3D mode): Interactive 3D Isometric WebGL */}
        <div
          className={`relative bg-[#d2dae3] ${
            viewLayout === 'quad' ? 'min-h-0 h-full overflow-hidden' : 'w-full h-full'
          }`}
        >
          <div className="pointer-events-none absolute top-1.5 left-2 z-10 px-1.5 py-0.5 rounded bg-white/90 border border-slate-300 text-[10px] font-mono font-semibold text-slate-700 tracking-wide">
            ISOMETRIC 3D
          </div>

          <div
            ref={containerRef}
            className="w-full h-full cursor-grab active:cursor-grabbing"
            aria-label="Interactive 3D ductwork viewport"
          />

          {/* Compact HUD (Only expanded in 3D-only mode with enough vertical room) */}
          {viewLayout === '3d' && viewportDims.h >= 210 && (
            <div className="pointer-events-none absolute top-8 left-2 z-10 bg-white/90 border border-slate-300 rounded px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-800 shadow-xs space-y-0.5">
              {vavDims ? (
                <>
                  <div>
                    VAV Box:{' '}
                    <span className="text-blue-700 font-semibold">
                      {vavDims.boxW}×{vavDims.boxH}×{vavDims.boxL} mm
                    </span>
                  </div>
                  <div>
                    Inlet Spigot:{' '}
                    <span className="text-emerald-700 font-semibold">Ø{vavDims.inletDia} mm</span>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    {isHoodRole ? 'Canopy Base:' : 'Inlet:'}{' '}
                    <span className="text-blue-700 font-semibold">
                      {specEntry?.isRoundPrimary ? `Ø${item.width1}` : `${item.width1}×${item.depth1}`} mm
                    </span>
                  </div>
                  {specEntry?.usesSecondDim && !isHoodRole && (
                    <div>
                      Outlet:{' '}
                      <span className="text-emerald-700 font-semibold">
                        {specEntry.isRoundSecondary
                          ? `Ø${item.width2 || item.width1}`
                          : `${item.width2 || item.width1}×${item.depth2 || item.depth1}`}{' '}
                        mm
                      </span>
                    </div>
                  )}
                  <div>
                    {isHoodRole ? 'Canopy Height' : specEntry?.lenLabel ?? 'Length'}:{' '}
                    <span className="text-slate-900 font-semibold">{item.lengthOrRadius} mm</span>
                    {specEntry?.usesOffsetDim
                      ? ` · Offset ${resolveOffsetDimensionMm(item, settings.fittingDefaults?.offsetDefaultMm ?? 250)} mm`
                      : specEntry?.usesAngle
                        ? ` · ${item.angle}°`
                        : ''}
                  </div>
                </>
              )}
              {itemSummary?.foldSummaryLabel && (
                <div className="text-amber-700 font-medium">
                  {itemSummary.foldSummaryLabel}
                </div>
              )}
            </div>
          )}

          {viewportDims.w >= 260 && viewportDims.h >= 150 && (
            <div className="pointer-events-none absolute bottom-1.5 right-2 z-10 bg-white/85 border border-slate-300 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-600 shadow-xs">
              Drag rotate · Scroll zoom · Right-drag pan
            </div>
          )}
        </div>

        {/* Q3 Bottom-Left: FRONT / END Orthographic */}
        <div className={viewLayout === 'quad' ? 'min-h-0 h-full overflow-hidden' : 'hidden'}>
          <DuctOrthoViews item={item} settings={settings} view="front" showSeams={showSeams} />
        </div>

        {/* Q4 Bottom-Right: SIDE / ELEVATION Orthographic */}
        <div className={viewLayout === 'quad' ? 'min-h-0 h-full overflow-hidden' : 'hidden'}>
          <DuctOrthoViews item={item} settings={settings} view="side" showSeams={showSeams} />
        </div>
      </div>

      {/* Dimension Summary Strip below Quad Viewport */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
        <div className="flex flex-wrap items-center gap-3">
          {vavDims ? (
            <>
              <span>
                VAV Box:{' '}
                <strong className="text-blue-700 dark:text-blue-400">
                  {vavDims.boxW}×{vavDims.boxH}×{vavDims.boxL} mm
                </strong>
              </span>
              <span>
                Inlet Spigot:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  Ø{vavDims.inletDia} mm
                </strong>
              </span>
            </>
          ) : (
            <>
              <span>
                {isHoodRole ? 'Canopy Base:' : 'Inlet:'}{' '}
                <strong className="text-blue-700 dark:text-blue-400">
                  {specEntry?.isRoundPrimary ? `Ø${item.width1}` : `${item.width1}×${item.depth1}`} mm
                </strong>
              </span>
              {specEntry?.usesSecondDim && !isHoodRole && (
                <span>
                  Outlet:{' '}
                  <strong className="text-emerald-700 dark:text-emerald-400">
                    {specEntry.isRoundSecondary
                      ? `Ø${item.width2 || item.width1}`
                      : `${item.width2 || item.width1}×${item.depth2 || item.depth1}`}{' '}
                    mm
                  </strong>
                </span>
              )}
              <span>
                {isHoodRole ? 'Height' : specEntry?.lenLabel ?? 'Length'}:{' '}
                <strong className="text-slate-900 dark:text-slate-100">{item.lengthOrRadius} mm</strong>
                {specEntry?.usesOffsetDim
                  ? ` · Offset ${resolveOffsetDimensionMm(item, settings.fittingDefaults?.offsetDefaultMm ?? 250)} mm`
                  : specEntry?.usesAngle
                    ? ` · ${item.angle}°`
                    : ''}
                {isHoodRole && hoodAlign ? ` · Plain Top (${hoodAlign})` : ''}
              </span>
            </>
          )}
        </div>
        {itemSummary?.foldSummaryLabel && (
          <span className="text-amber-700 dark:text-amber-400 font-medium truncate">
            {itemSummary.foldSummaryLabel}
          </span>
        )}
      </div>

      {/* Standalone Vertical Drag Resize Handle */}
      {!isExpanded && !fillHeight && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize Geometry Preview height"
          title="Drag vertically to resize Geometry Preview"
          onMouseDown={(e) => {
            const defaultH =
              viewLayout === 'quad' ? (compact ? 380 : 470) : compact ? 288 : 384;
            dragStartRef.current = { y: e.clientY, h: manualHeightPx ?? defaultH };
            setIsResizingHeight(true);
          }}
          className="h-1.5 w-full bg-slate-100 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 cursor-row-resize flex items-center justify-center group"
        >
          <span className="w-10 h-0.5 rounded-full bg-slate-400/70 group-hover:bg-blue-500 transition-colors" />
        </div>
      )}
    </div>
  );
};
