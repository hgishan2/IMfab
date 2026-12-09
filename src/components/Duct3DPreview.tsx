import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Box, Columns2, Grid, Layers, RotateCcw } from 'lucide-react';
import { DuctItem, FabricationSettings } from '../types/duct';
import { getFittingCatalogEntry, normalizeFittingType } from '../lib/constants';
import { scaleCustomPartGeometry } from '../lib/customLibrary';
import { summarizeDuctItem } from '../lib/unfolding';
import { DuctOrthoViews } from './DuctOrthoViews';

interface Duct3DPreviewProps {
  item: DuctItem | null;
  settings: FabricationSettings;
  compact?: boolean;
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
  showSeamsAndFlanges: boolean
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

  if (ft === 'Straight Duct') {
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
    const isEcc = ft === 'Eccentric Reducer';
    const offX = isEcc ? -(W1 - W2) * 0.5 : 0;
    const offY = isEcc ? -(D1 - D2) * 0.5 : 0;
    const ringA = makeRectLoop(0, 0, -LR * 0.5, W1, D1);
    const ringB = makeRectLoop(offX, offY, LR * 0.5, W2, D2);
    root.add(buildLoftedQuadRing(ringA, ringB, outerMat, innerMat, edgeMat, wireframe));
    if (hasFlange) {
      const f1 = buildHollowFlangeFrame(W1, D1, flangeRim, 0.022, flangeMat, edgeMat);
      f1.position.z = -LR * 0.5;
      const f2 = buildHollowFlangeFrame(W2, D2, flangeRim, 0.022, flangeMat, edgeMat);
      f2.position.set(offX, offY, LR * 0.5);
      root.add(f1, f2);
    }
  } else if (ft === 'Offset') {
    const alpha = (Math.min(60, Math.max(5, item.angle || 28)) * Math.PI) / 180;
    const shift = LR * Math.tan(alpha);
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
    const geo = new THREE.CylinderGeometry(r2, r1, coneLen, 32, 1, true);
    geo.rotateX(Math.PI / 2);
    addShellGeometry(root, geo, outerMat, innerMat, wireframe);
    if (showSeamsAndFlanges) {
      const c1 = new THREE.Mesh(new THREE.TorusGeometry(r1 + 0.004, 0.006, 6, 28), seamMat);
      c1.position.z = -coneLen * 0.5;
      const c2 = new THREE.Mesh(new THREE.TorusGeometry(r2 + 0.004, 0.006, 6, 28), seamMat);
      c2.position.z = coneLen * 0.5;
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
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [viewLayout, setViewLayout] = useState<'quad' | '3d'>('quad');
  const [wireframe, setWireframe] = useState<boolean>(false);
  const [showSeams, setShowSeams] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(true);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const ductGroupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});
  const resetViewRef = useRef<() => void>(() => {});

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
    scene.background = new THREE.Color('#eaf0f7');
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
    renderer.setSize(width, height);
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

    controls.addEventListener('change', requestRender);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry || !renderer) return;
      const nw = Math.max(200, Math.round(entry.contentRect.width));
      const nh = Math.max(180, Math.round(entry.contentRect.height));
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      requestRender();
    });
    ro.observe(el);

    requestRender();

    return () => {
      ro.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      controls.removeEventListener('change', requestRender);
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

    const meshGroup = buildDuctCompositeMesh(item, wireframe, showSeams);
    scene.add(meshGroup);
    ductGroupRef.current = meshGroup;

    const box = new THREE.Box3().setFromObject(meshGroup);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(0.25, size.x, size.y, size.z);

    if (grid) {
      grid.visible = showGrid;
      grid.position.y = box.min.y - 0.08;
    }

    const fitCamera = () => {
      const dist = maxDim * 1.65;
      camera.position.set(dist * 0.88, dist * 0.56, dist * 0.96);
      controls.target.set(0, 0, 0);
      controls.update();
      requestRenderRef.current();
    };
    resetViewRef.current = fitCamera;
    fitCamera();
  }, [item, wireframe, showSeams, showGrid]);

  useEffect(() => {
    if (gridRef.current) {
      gridRef.current.visible = showGrid;
      requestRenderRef.current();
    }
  }, [showGrid]);

  if (!item) {
    return (
      <div className="flex items-center justify-center h-64 bg-[#eaf0f7] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-xs text-slate-600 dark:text-slate-400">
        Select or add a duct item to inspect its 3D geometry.
      </div>
    );
  }

  const ft = normalizeFittingType(item.fittingType);
  const displayTitle =
    ft === 'Custom DXF' && item.customData?.name
      ? `${ft} (${item.customData.name})`
      : ft;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden flex flex-col">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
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
            title="Reset 3D camera orbit"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>
      </div>

      {/* 4-Section CAMduct Quad Grid (keeps 3D canvas always mounted for smooth toggle) */}
      <div
        className={
          viewLayout === 'quad'
            ? `grid grid-cols-1 md:grid-cols-2 grid-rows-2 gap-px bg-slate-300 dark:bg-slate-700 ${
                compact ? 'h-[380px]' : 'h-[470px]'
              }`
            : `relative bg-[#eaf0f7] ${compact ? 'h-72' : 'h-96'}`
        }
      >
        {/* Q1 Top-Left: TOP / PLAN Orthographic */}
        <div className={viewLayout === 'quad' ? 'min-h-0 h-full overflow-hidden' : 'hidden'}>
          <DuctOrthoViews item={item} settings={settings} view="top" showSeams={showSeams} />
        </div>

        {/* Q2 Top-Right (or Full in 3D mode): Interactive 3D Isometric WebGL */}
        <div
          className={`relative bg-[#eaf0f7] ${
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

          {/* Compact HUD (Only expanded in 3D-only mode to keep 4-view clean) */}
          {viewLayout === '3d' && (
            <div className="pointer-events-none absolute top-8 left-2 z-10 bg-white/90 border border-slate-300 rounded px-2.5 py-1.5 text-[11px] font-mono tabular-nums text-slate-800 shadow-xs space-y-0.5">
              <div>
                Inlet:{' '}
                <span className="text-blue-700 font-semibold">
                  {specEntry?.isRoundPrimary ? `Ø${item.width1}` : `${item.width1}×${item.depth1}`} mm
                </span>
              </div>
              {specEntry?.usesSecondDim && (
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
                {specEntry?.lenLabel ?? 'Length'}:{' '}
                <span className="text-slate-900 font-semibold">{item.lengthOrRadius} mm</span>
                {specEntry?.usesAngle ? ` · ${item.angle}°` : ''}
              </div>
              {itemSummary?.foldSummaryLabel && (
                <div className="text-amber-700 font-medium">
                  {itemSummary.foldSummaryLabel}
                </div>
              )}
            </div>
          )}

          <div className="pointer-events-none absolute bottom-1.5 right-2 z-10 bg-white/85 border border-slate-300 rounded px-1.5 py-0.5 text-[10px] font-mono text-slate-600 shadow-xs">
            Drag rotate · Scroll zoom · Right-drag pan
          </div>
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
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
        <div className="flex flex-wrap items-center gap-3">
          <span>
            Inlet:{' '}
            <strong className="text-blue-700 dark:text-blue-400">
              {specEntry?.isRoundPrimary ? `Ø${item.width1}` : `${item.width1}×${item.depth1}`} mm
            </strong>
          </span>
          {specEntry?.usesSecondDim && (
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
            {specEntry?.lenLabel ?? 'Length'}:{' '}
            <strong className="text-slate-900 dark:text-slate-100">{item.lengthOrRadius} mm</strong>
            {specEntry?.usesAngle ? ` · ${item.angle}°` : ''}
          </span>
        </div>
        {itemSummary?.foldSummaryLabel && (
          <span className="text-amber-700 dark:text-amber-400 font-medium truncate">
            {itemSummary.foldSummaryLabel}
          </span>
        )}
      </div>
    </div>
  );
};
