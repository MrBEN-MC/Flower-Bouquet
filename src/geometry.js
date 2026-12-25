import { SURFACE_CHARS, MATRIX_TOKENS, LOVE_STREAM } from "./themes.js";

// Deterministic PRNG so the bouquet structure is consistent across reloads
function createRng(seed = 20261225) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function rotatePoint(x, y, z, rx, ry, rz) {
  // Rotate X
  const cx = Math.cos(rx), sx = Math.sin(rx);
  let y1 = y * cx - z * sx;
  let z1 = y * sx + z * cx;
  // Rotate Y
  const cy = Math.cos(ry), sy = Math.sin(ry);
  let x2 = x * cy + z1 * sy;
  let z2 = -x * sy + z1 * cy;
  // Rotate Z
  const cz = Math.cos(rz), sz = Math.sin(rz);
  let x3 = x2 * cz - y1 * sz;
  let y3 = x2 * sz + y1 * cz;
  return [x3, y3, z2];
}

function pickSurfaceChar(rng, matrixBias = 0.22) {
  if (rng() < matrixBias) {
    return MATRIX_TOKENS[Math.floor(rng() * MATRIX_TOKENS.length)];
  }
  return SURFACE_CHARS[Math.floor(rng() * SURFACE_CHARS.length)];
}

function pickLoveChar(streamIdx, rng, matrixBias = 0.14) {
  if (rng() < matrixBias) {
    return MATRIX_TOKENS[Math.floor(rng() * MATRIX_TOKENS.length)];
  }
  return LOVE_STREAM[streamIdx % LOVE_STREAM.length];
}

/**
 * Generates a single 3D layered rose using phyllotaxis spiral petals.
 * Returns an array of point objects with local & world coordinates.
 */
function generateRose(rng, options) {
  const {
    cx,
    cy,
    cz,
    scale = 1.0,
    tiltX = 0.32,
    tiltY = 0,
    tiltZ = 0,
    roseIndex = 0,
    appearStart = 0,
    appearEnd = 0,
    petalCount = 34,
  } = options;

  const points = [];
  const goldenAngle = 2.39996323; // ~137.5 deg

  for (let p = 0; p < petalCount; p++) {
    const t = p / (petalCount - 1); // 0 (innermost) -> 1 (outermost)
    const theta = p * goldenAngle;

    // Cupping angle: inner petals point up, outer petals flare out
    const flare = 0.14 + Math.pow(t, 0.85) * 1.15;
    const baseRadius = (8 + Math.pow(t, 0.78) * 56) * scale;
    const petalHeight = (22 + t * 28) * scale;
    const petalWidth = (14 + t * 34) * scale;

    // Sample denser grid across each petal (u across width, v from base to tip)
    const uSteps = t < 0.25 ? 7 : t < 0.6 ? 9 : 11;
    const vSteps = t < 0.25 ? 8 : t < 0.6 ? 10 : 12;
    let streamCursor = Math.floor(rng() * LOVE_STREAM.length);

    for (let iv = 0; iv < vSteps; iv++) {
      const v = iv / (vSteps - 1); // 0 = base, 1 = tip
      for (let iu = 0; iu < uSteps; iu++) {
        const u = (iu / (uSteps - 1)) * 2 - 1; // -1 to +1

        // Heart/rose petal silhouette width profile
        const widthProfile = Math.sin(Math.pow(v, 0.62) * Math.PI * 0.92);
        const localW = u * petalWidth * 0.52 * (0.28 + 0.72 * widthProfile);

        // Cupped curvature + outer rim curl-back
        const cupDepth = (1 - u * u) * 7.5 * scale * (0.4 + 0.6 * t);
        const rimCurl = Math.pow(v, 2.6) * (6 + t * 14) * scale;
        const ruffle = Math.sin(u * 3.1 + p * 0.7) * 2.1 * scale * v * t;

        // Open bloom coordinates
        const rOut = baseRadius + v * Math.sin(flare) * petalHeight + rimCurl * 0.45;
        const py = -(v * Math.cos(flare) * petalHeight - rimCurl * 0.25 + ruffle * 0.35) + 14 * scale;
        const pxLocal = rOut - cupDepth * 0.35;
        const pzLocal = localW;

        // Closed flower bud coordinates (tighter radius, upright cup, minimal curl)
        const budFlare = 0.08 + Math.pow(t, 0.9) * 0.22;
        const budBaseR = (4 + Math.pow(t, 0.85) * 16) * scale;
        const budR = budBaseR + v * Math.sin(budFlare) * petalHeight * 0.72;
        const budPy = -(v * Math.cos(budFlare) * petalHeight * 0.95) + 18 * scale;
        const budPxLocal = budR - cupDepth * 0.15;
        const budPzLocal = localW * (0.42 + 0.18 * (1 - v));

        // Rotate around rose's Y axis by theta
        const cosT = Math.cos(theta);
        const sinT = Math.sin(theta);
        const rx = pxLocal * cosT - pzLocal * sinT;
        const rz = pxLocal * sinT + pzLocal * cosT;

        const brx = budPxLocal * cosT - budPzLocal * sinT;
        const brz = budPxLocal * sinT + budPzLocal * cosT;

        // Apply rose tilt
        const [wx, wy, wz] = rotatePoint(rx, py, rz, tiltX, tiltY, tiltZ);
        const [bwx, bwy, bwz] = rotatePoint(brx, budPy, brz, tiltX, tiltY, tiltZ);

        // Determine shading layer with sharp sculpted petal rims
        let colorRole = "mid";
        const isRim = v > 0.85 || (v > 0.45 && Math.abs(u) > 0.86);
        if (t < 0.24) {
          colorRole = v < 0.42 ? "shadow" : isRim ? "mid" : "core";
        } else if (t < 0.56) {
          colorRole = v < 0.24 ? "shadow" : isRim ? "rim" : v < 0.52 ? "core" : "mid";
        } else {
          colorRole = v < 0.22 ? "shadow" : isRim ? "rim" : v < 0.5 ? "mid" : "outer";
        }

        const alphaBase = isRim
          ? 0.96
          : 0.62 + 0.34 * (1 - Math.abs(u) * 0.32) * (0.45 + 0.55 * v);
        const sizeBias = (isRim ? 1.15 : 0.96) * (0.86 + 0.28 * scale);

        const ch = pickLoveChar(streamCursor++, rng, isRim ? 0.12 : 0.14);

        points.push({
          x: cx + wx,
          y: cy + wy,
          z: cz + wz,
          bx: cx + bwx,
          by: cy + bwy,
          bz: cz + bwz,
          ox: cx,
          oy: cy,
          oz: cz,
          kind: "rose",
          roseIndex,
          appearStart,
          appearEnd,
          colorRole,
          char: ch,
          alpha: Math.min(0.98, alphaBase),
          sizeBias,
          phase: rng() * Math.PI * 2,
        });
      }
    }
  }

  return points;
}

/**
 * Generates stems, leaves, translucent dot-matrix wrapping, ribbon bow, and hanging gift tag.
 */
function generateBouquetBody(rng, roseCenters) {
  const points = [];
  const waistY = 112;
  const bottomY = 238;

  // 1. Stems from each rose converging through the ribbon waist
  roseCenters.forEach((rc, idx) => {
    const steps = 38;
    const endX = rc.cx * 0.22 + (idx % 2 === 0 ? -4 : 4);
    const endZ = rc.cz * 0.25;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const y = rc.cy + 18 + t * (bottomY - (rc.cy + 18));
      // Smooth S-curve through waistY
      const waistFactor = Math.exp(-Math.pow((y - waistY) / 48, 2));
      const x = rc.cx * (1 - t) * (1 - 0.85 * waistFactor) + endX * t;
      const z = rc.cz * (1 - t) * (1 - 0.85 * waistFactor) + endZ * t;

      // 3 points around stem thickness
      for (let s = 0; s < 3; s++) {
        const ang = (s / 3) * Math.PI * 2 + i * 0.4;
        const rad = 2.4;
        points.push({
          x: x + Math.cos(ang) * rad,
          y,
          z: z + Math.sin(ang) * rad,
          kind: "body",
          appearStart: 0.9,
          appearEnd: 2.6,
          colorRole: s === 0 ? "stemLight" : "stemDark",
          char: pickSurfaceChar(rng, 0.35),
          alpha: 0.78,
          sizeBias: 0.82,
          phase: rng() * Math.PI * 2,
        });
      }
    }
  });

  // 2. Emerald-sage leaves with central veins around the upper collar of the bouquet
  const leafCount = 24;
  for (let l = 0; l < leafCount; l++) {
    const ang = (l / leafCount) * Math.PI * 2 + rng() * 0.22;
    const baseR = 68 + rng() * 50;
    const bx = Math.cos(ang) * baseR;
    const bz = Math.sin(ang) * baseR * 0.78;
    const by = -48 + rng() * 44;

    for (let iv = 0; iv < 9; iv++) {
      const v = iv / 8;
      const w = Math.sin(v * Math.PI) * 18;
      for (let iu = -3; iu <= 3; iu++) {
        const u = iu / 3;
        const lx = bx + Math.cos(ang) * v * 52 - Math.sin(ang) * u * w;
        const lz = bz + Math.sin(ang) * v * 52 + Math.cos(ang) * u * w;
        const ly = by + v * 28 + (1 - v) * -12;
        const isVeinOrEdge = iu === 0 || Math.abs(iu) === 3 || v > 0.85;
        points.push({
          x: lx,
          y: ly,
          z: lz,
          kind: "body",
          appearStart: 1.0,
          appearEnd: 2.8,
          colorRole: isVeinOrEdge ? "stemLight" : "stemDark",
          char: pickSurfaceChar(rng, 0.3),
          alpha: isVeinOrEdge ? 0.86 : 0.68,
          sizeBias: isVeinOrEdge ? 0.9 : 0.84,
          phase: rng() * Math.PI * 2,
        });
      }
    }
  }

  // 2b. Delicate baby's breath clusters tucked between roses
  const breathCount = 16;
  for (let b = 0; b < breathCount; b++) {
    const ang = (b / breathCount) * Math.PI * 2 + 0.18;
    const rad = 52 + rng() * 78;
    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad * 0.76;
    const cy = -88 + rng() * 42;
    for (let f = 0; f < 6; f++) {
      const fx = cx + (rng() - 0.5) * 22;
      const fy = cy + (rng() - 0.5) * 18;
      const fz = cz + (rng() - 0.5) * 22;
      points.push({
        x: fx,
        y: fy,
        z: fz,
        kind: "body",
        appearStart: 2.2,
        appearEnd: 3.8,
        colorRole: "sparkleWarm",
        char: rng() < 0.5 ? "*" : "+",
        alpha: 0.88,
        sizeBias: 0.92,
        phase: rng() * Math.PI * 2,
        twinkle: true,
      });
    }
  }

  // 3. Translucent conical/pleated bouquet wrapping (dot-matrix mesh)
  const wrapRows = 54;
  for (let r = 0; r < wrapRows; r++) {
    const tv = r / (wrapRows - 1); // 0 = top rim (-85), 1 = bottom (235)
    const y = -82 + tv * 316;

    // Hourglass profile pinched at waistY (tv ~ 0.61)
    let radius;
    if (y < waistY) {
      const k = (waistY - y) / (waistY - -82);
      radius = 28 + Math.pow(k, 0.78) * 138;
    } else {
      const k = (y - waistY) / (234 - waistY);
      radius = 28 + Math.pow(k, 0.9) * 34;
    }

    const cols = Math.floor(24 + radius * 0.28);
    for (let c = 0; c < cols; c++) {
      const theta = (c / cols) * Math.PI * 2 + (r % 2) * 0.08;
      // Pleat folds
      const pleat = Math.sin(theta * 9 + tv * 2.2) * (4 + (1 - tv) * 7);
      const rr = radius + pleat;
      const x = Math.cos(theta) * rr;
      const z = Math.sin(theta) * rr * 0.82;

      // Leave front top slightly open so roses shine through
      if (y < -15 && z > 45 && rng() < 0.45) continue;

      const isEdge = tv < 0.08 || Math.abs(pleat) > 5.5;
      points.push({
        x,
        y,
        z,
        kind: "body",
        appearStart: 1.1,
        appearEnd: 3.1,
        colorRole: isEdge ? "wrapHi" : "wrapLo",
        char: pickSurfaceChar(rng, 0.68),
        alpha: isEdge ? 0.62 : 0.36,
        sizeBias: isEdge ? 0.86 : 0.72,
        phase: rng() * Math.PI * 2,
      });
    }
  }

  // 4. Sparkling Silk Ribbon Bow at the waist
  // Center waist band
  for (let i = 0; i < 65; i++) {
    const theta = (i / 65) * Math.PI * 2;
    for (let h = -2; h <= 2; h++) {
      const r = 30 + Math.abs(h) * 0.6;
      points.push({
        x: Math.cos(theta) * r,
        y: waistY + h * 3.2,
        z: Math.sin(theta) * r * 0.84,
        kind: "ribbon",
        appearStart: 1.5,
        appearEnd: 3.2,
        colorRole: Math.abs(h) === 2 ? "ribbonCream" : "ribbonShade",
        char: pickSurfaceChar(rng, 0.45),
        alpha: 0.88,
        sizeBias: 0.9,
        phase: rng() * Math.PI * 2,
        twinkle: rng() < 0.22,
      });
    }
  }

  // Left & Right Bow Loops
  [-1, 1].forEach((side) => {
    const loopSteps = 44;
    for (let i = 0; i < loopSteps; i++) {
      const t = (i / (loopSteps - 1)) * Math.PI * 2;
      // Figure-loop parametric curve
      const lx = side * (16 + 38 * Math.sin(t * 0.5) * Math.sin(t * 0.5) + 12 * Math.cos(t));
      const ly = waistY - 8 + Math.sin(t) * 20 - Math.sin(t * 0.5) * 8;
      const lz = 30 + Math.cos(t) * 9;

      for (let w = -3; w <= 3; w++) {
        const isBorder = Math.abs(w) >= 2;
        points.push({
          x: lx + side * w * 0.7,
          y: ly + w * 2.2,
          z: lz + (3 - Math.abs(w)) * 1.4,
          kind: "ribbon",
          appearStart: 1.6,
          appearEnd: 3.3,
          colorRole: isBorder ? "ribbonCream" : "ribbonShade",
          char: pickSurfaceChar(rng, 0.5),
          alpha: isBorder ? 0.95 : 0.74,
          sizeBias: isBorder ? 0.95 : 0.82,
          phase: rng() * Math.PI * 2,
          twinkle: rng() < 0.28,
        });
      }
    }

    // Hanging ribbon tails
    for (let i = 0; i < 42; i++) {
      const t = i / 41;
      const tx = side * (10 + t * 28 + Math.sin(t * 4.5) * 4);
      const ty = waistY + 6 + t * 116;
      const tz = 30 + Math.sin(t * 3.1) * 5;
      for (let w = -3; w <= 3; w++) {
        const isBorder = Math.abs(w) === 3;
        points.push({
          x: tx + w * 2.4,
          y: ty,
          z: tz,
          kind: "ribbon",
          appearStart: 1.7,
          appearEnd: 3.4,
          colorRole: isBorder ? "ribbonCream" : "ribbonShade",
          char: pickSurfaceChar(rng, 0.48),
          alpha: isBorder ? 0.92 : 0.72,
          sizeBias: 0.86,
          phase: rng() * Math.PI * 2,
          twinkle: rng() < 0.2,
        });
      }
    }
  });

  // 5. Hanging Gift Tag (string + tag anchor for crisp dynamic text rendering)
  const tagAnchor = { x: 26, y: waistY + 12, z: 34 };
  const tagCenter = { x: 74, y: waistY + 52, z: 42 };
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    points.push({
      x: tagAnchor.x + (tagCenter.x - 28 - tagAnchor.x) * t,
      y: tagAnchor.y + (tagCenter.y - 10 - tagAnchor.y) * t + Math.sin(t * Math.PI) * 5,
      z: tagAnchor.z + (tagCenter.z - tagAnchor.z) * t,
      kind: "ribbon",
      appearStart: 1.9,
      appearEnd: 3.4,
      colorRole: "ribbonCream",
      char: ".",
      alpha: 0.85,
      sizeBias: 0.8,
      phase: 0,
    });
  }

  return { points, tagCenter };
}

/**
 * Generates ambient floating/drifting petals around the bouquet.
 */
function generateDriftingPetals(rng, count = 26) {
  const petals = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 120 + rng() * 190;
    petals.push({
      baseX: Math.cos(angle) * dist,
      baseY: -220 + rng() * 440,
      baseZ: Math.sin(angle) * dist * 0.7,
      speedY: 12 + rng() * 18,
      swayAmp: 12 + rng() * 18,
      swayFreq: 0.5 + rng() * 0.8,
      phase: rng() * Math.PI * 2,
      rotSpeed: (rng() - 0.5) * 1.4,
      scale: 0.55 + rng() * 0.65,
      chars: Array.from({ length: 7 }, () => pickSurfaceChar(rng, 0.25)),
    });
  }
  return petals;
}

export function createBouquetScene() {
  const rng = createRng(20261225);

  // 1 central hero rose (visible from t=0) + 6 surrounding roses blooming t=4..10s
  const roseSpecs = [
    { cx: 0, cy: -102, cz: 22, scale: 1.08, tiltX: 0.34, tiltY: 0.0, tiltZ: 0.0, appearStart: 0, appearEnd: 0, petalCount: 46 },
    { cx: -84, cy: -116, cz: -10, scale: 0.86, tiltX: 0.36, tiltY: -0.45, tiltZ: -0.22, appearStart: 3.9, appearEnd: 5.2, petalCount: 38 },
    { cx: 82, cy: -112, cz: -8, scale: 0.88, tiltX: 0.36, tiltY: 0.45, tiltZ: 0.22, appearStart: 4.8, appearEnd: 6.1, petalCount: 38 },
    { cx: -48, cy: -158, cz: -28, scale: 0.84, tiltX: 0.22, tiltY: -0.25, tiltZ: -0.14, appearStart: 5.7, appearEnd: 7.0, petalCount: 36 },
    { cx: 48, cy: -154, cz: -26, scale: 0.84, tiltX: 0.22, tiltY: 0.25, tiltZ: 0.14, appearStart: 6.6, appearEnd: 7.9, petalCount: 36 },
    { cx: -92, cy: -66, cz: 14, scale: 0.8, tiltX: 0.48, tiltY: -0.52, tiltZ: -0.28, appearStart: 7.5, appearEnd: 8.8, petalCount: 36 },
    { cx: 90, cy: -64, cz: 16, scale: 0.8, tiltX: 0.48, tiltY: 0.52, tiltZ: 0.28, appearStart: 8.4, appearEnd: 9.8, petalCount: 36 },
  ];

  const allPoints = [];
  roseSpecs.forEach((spec, idx) => {
    const rosePts = generateRose(rng, { ...spec, roseIndex: idx });
    allPoints.push(...rosePts);
  });

  const { points: bodyPts, tagCenter } = generateBouquetBody(rng, roseSpecs);
  allPoints.push(...bodyPts);

  const driftingPetals = generateDriftingPetals(rng, 24);

  return {
    points: allPoints,
    tagCenter,
    driftingPetals,
    heroCenter: { x: 0, y: -102, z: 22 },
  };
}
