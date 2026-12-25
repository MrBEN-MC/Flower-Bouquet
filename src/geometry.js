import { SURFACE_CHARS, MATRIX_TOKENS, LOVE_STREAM } from "./themes.js?v=5";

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
 * Generates a single 3D layered rose with distinct concentric petal rings
 * so every individual petal's curved silhouette and bright rim is clearly visible.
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
    ringCount = 5,
  } = options;

  const points = [];
  let streamCursor = Math.floor(rng() * LOVE_STREAM.length);

  // Concentric rings stepped like a terraced dome from tallest center bud down to wide, larger outer petals
  const rings = [
    { count: 5, flare: 0.16, rBase: 4, height: 32, width: 21, curl: 3, yOff: -11, t: 0.05 },
    { count: 6, flare: 0.42, rBase: 11, height: 34, width: 31, curl: 6, yOff: -6, t: 0.28 },
    { count: 7, flare: 0.74, rBase: 19, height: 36, width: 42, curl: 11, yOff: 0, t: 0.52 },
    { count: 8, flare: 1.08, rBase: 27, height: 40, width: 52, curl: 16, yOff: 6, t: 0.76 },
    { count: 8, flare: 1.38, rBase: 35, height: 42, width: 60, curl: 20, yOff: 12, t: 0.98 },
  ].slice(0, ringCount);

  for (let rIdx = 0; rIdx < rings.length; rIdx++) {
    const ring = rings[rIdx];
    const ringOffset = rIdx * 0.44;

    for (let p = 0; p < ring.count; p++) {
      const theta = (p / ring.count) * Math.PI * 2 + ringOffset + (rng() - 0.5) * 0.06;
      const baseRadius = ring.rBase * scale;
      const petalHeight = ring.height * scale;
      const petalWidth = ring.width * scale;
      const flare = ring.flare;
      const t = ring.t;

      // Finer sampling to match smaller, crisper petal characters on larger petals
      const vSteps = rIdx === 0 ? 8 : rIdx < 3 ? 10 : 12;
      const uSteps = rIdx === 0 ? 8 : rIdx < 3 ? 11 : 13;

      for (let iv = 0; iv < vSteps; iv++) {
        const v = iv / (vSteps - 1); // 0 = base, 1 = top lip
        for (let iu = 0; iu < uSteps; iu++) {
          const u = (iu / (uSteps - 1)) * 2 - 1; // -1 to +1

          // Broad rounded rose-petal fan profile
          const widthProfile = Math.sin(Math.pow(v, 0.52) * Math.PI * 0.88);
          const localW = u * petalWidth * 0.54 * (0.28 + 0.72 * widthProfile);

          // Deep cup + curled-back outer lip
          const cupDepth = (1 - u * u) * 7.2 * scale * (0.35 + 0.65 * t);
          const rimCurl = Math.pow(v, 3.0) * ring.curl * scale;
          const arch = (1 - u * u) * 2.4 * scale * v;

          // Open bloom coordinates
          const rOut = baseRadius + v * Math.sin(flare) * petalHeight + rimCurl * 0.55;
          const py = -(v * Math.cos(flare) * petalHeight - rimCurl * 0.36 + arch * 0.25) + (12 + ring.yOff) * scale;
          const pxLocal = rOut - cupDepth * 0.35;
          const pzLocal = localW;

          // Closed flower bud coordinates (tight, upright cup)
          const budFlare = 0.06 + Math.pow(t, 0.9) * 0.16;
          const budBaseR = (3 + Math.pow(t, 0.85) * 11) * scale;
          const budR = budBaseR + v * Math.sin(budFlare) * petalHeight * 0.65;
          const budPy = -(v * Math.cos(budFlare) * petalHeight * 0.95) + 16 * scale;
          const budPxLocal = budR - cupDepth * 0.15;
          const budPzLocal = localW * (0.38 + 0.16 * (1 - v));

          const cosT = Math.cos(theta);
          const sinT = Math.sin(theta);
          const rx = pxLocal * cosT - pzLocal * sinT;
          const rz = pxLocal * sinT + pzLocal * cosT;

          const brx = budPxLocal * cosT - budPzLocal * sinT;
          const brz = budPxLocal * sinT + budPzLocal * cosT;

          const [wx, wy, wz] = rotatePoint(rx, py, rz, tiltX, tiltY, tiltZ);
          const [bwx, bwy, bwz] = rotatePoint(brx, budPy, brz, tiltX, tiltY, tiltZ);

          // Crisp bright rim ONLY on the top curled edge; velvety gradient across the face;
          // dark shadow tucked at the base of each petal for deep 3D tier separation.
          const isRim = v >= 0.88;

          let colorRole = "mid";
          if (v < 0.24) {
            colorRole = "shadow";
          } else if (isRim) {
            colorRole = "rim";
          } else if (rIdx === 0) {
            colorRole = v < 0.55 ? "core" : "mid";
          } else if (rIdx === 1) {
            colorRole = v < 0.45 ? "core" : "mid";
          } else if (rIdx === 2) {
            colorRole = v < 0.42 ? "core" : v < 0.74 ? "mid" : "outer";
          } else {
            colorRole = v < 0.38 ? "core" : v < 0.72 ? "mid" : "outer";
          }

          const alphaBase = isRim
            ? 0.98
            : v < 0.24
            ? 0.52
            : 0.78 + 0.18 * v;
          // Ultra-fine 2-4px ASCII characters on the petals without changing flower size
          const sizeBias = (isRim ? 0.36 : 0.3) * (0.88 + 0.12 * scale);
          const ch = pickLoveChar(streamCursor++, rng, isRim ? 0.06 : 0.1);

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
  }

  // Dark green sepal calyx collar beneath each rose to frame and separate it from neighbors
  const sepalCount = 6;
  for (let s = 0; s < sepalCount; s++) {
    const sAng = (s / sepalCount) * Math.PI * 2 + 0.25;
    for (let iv = 0; iv < 5; iv++) {
      const v = iv / 4;
      const w = (1 - v) * 8 * scale;
      for (let iu = -1; iu <= 1; iu++) {
        const rSep = (14 + v * 32) * scale;
        const pySep = (14 + v * 12) * scale;
        const cosT = Math.cos(sAng);
        const sinT = Math.sin(sAng);
        const rx = rSep * cosT - iu * w * sinT;
        const rz = rSep * sinT + iu * w * cosT;
        const [wx, wy, wz] = rotatePoint(rx, pySep, rz, tiltX, tiltY, tiltZ);
        points.push({
          x: cx + wx,
          y: cy + wy,
          z: cz + wz,
          bx: cx + wx * 0.45,
          by: cy + wy * 0.45,
          bz: cz + wz * 0.45,
          ox: cx,
          oy: cy,
          oz: cz,
          kind: "rose",
          roseIndex,
          appearStart,
          appearEnd,
          colorRole: "stemDark",
          char: pickSurfaceChar(rng, 0.35),
          alpha: 0.86,
          sizeBias: 0.65 * scale,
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

  // 3. Fuller, richer translucent conical/pleated bouquet wrapping
  const wrapRows = 72;
  for (let r = 0; r < wrapRows; r++) {
    const tv = r / (wrapRows - 1); // 0 = top rim (-85), 1 = bottom (235)
    const y = -82 + tv * 316;

    // Hourglass profile pinched at waistY (tv ~ 0.61)
    let radius;
    if (y < waistY) {
      const k = (waistY - y) / (waistY - -82);
      radius = 28 + Math.pow(k, 0.78) * 144;
    } else {
      const k = (y - waistY) / (234 - waistY);
      radius = 28 + Math.pow(k, 0.9) * 36;
    }

    const cols = Math.floor(38 + radius * 0.42);
    for (let c = 0; c < cols; c++) {
      const theta = (c / cols) * Math.PI * 2 + (r % 2) * 0.08;
      // Pleat folds
      const pleat = Math.sin(theta * 9 + tv * 2.2) * (4 + (1 - tv) * 7);
      const rr = radius + pleat;
      const x = Math.cos(theta) * rr;
      const z = Math.sin(theta) * rr * 0.82;

      const isEdge = tv < 0.08 || Math.abs(pleat) > 5.0;
      points.push({
        x,
        y,
        z,
        kind: "body",
        appearStart: 1.1,
        appearEnd: 3.1,
        colorRole: isEdge ? "wrapHi" : "wrapLo",
        char: pickSurfaceChar(rng, 0.62),
        alpha: isEdge ? 0.82 : 0.56,
        sizeBias: isEdge ? 0.82 : 0.72,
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

  // 11 roses well-spaced with dark calyx framing so every bloom is distinct one-by-one
  const roseSpecs = [
    { cx: 0, cy: -104, cz: 30, scale: 0.94, tiltX: -0.26, tiltY: 0.0, tiltZ: 0.0, appearStart: 0, appearEnd: 0, ringCount: 5 },
    { cx: -96, cy: -116, cz: 4, scale: 0.76, tiltX: -0.32, tiltY: -0.4, tiltZ: -0.18, appearStart: 3.8, appearEnd: 5.0, ringCount: 5 },
    { cx: 94, cy: -114, cz: 6, scale: 0.78, tiltX: -0.32, tiltY: 0.4, tiltZ: 0.18, appearStart: 4.4, appearEnd: 5.6, ringCount: 5 },
    { cx: -54, cy: -172, cz: -22, scale: 0.75, tiltX: -0.18, tiltY: -0.24, tiltZ: -0.1, appearStart: 5.0, appearEnd: 6.2, ringCount: 4 },
    { cx: 54, cy: -170, cz: -20, scale: 0.75, tiltX: -0.18, tiltY: 0.24, tiltZ: 0.1, appearStart: 5.6, appearEnd: 6.8, ringCount: 4 },
    { cx: -108, cy: -54, cz: 26, scale: 0.74, tiltX: -0.44, tiltY: -0.48, tiltZ: -0.24, appearStart: 6.2, appearEnd: 7.4, ringCount: 4 },
    { cx: 106, cy: -52, cz: 28, scale: 0.74, tiltX: -0.44, tiltY: 0.48, tiltZ: 0.24, appearStart: 6.8, appearEnd: 8.0, ringCount: 4 },
    { cx: 0, cy: -190, cz: -34, scale: 0.72, tiltX: -0.12, tiltY: 0.0, tiltZ: 0.0, appearStart: 7.3, appearEnd: 8.5, ringCount: 4 },
    { cx: -44, cy: -42, cz: 54, scale: 0.72, tiltX: -0.48, tiltY: -0.22, tiltZ: -0.1, appearStart: 7.8, appearEnd: 9.0, ringCount: 4 },
    { cx: 46, cy: -40, cz: 54, scale: 0.72, tiltX: -0.48, tiltY: 0.22, tiltZ: 0.1, appearStart: 8.3, appearEnd: 9.4, ringCount: 4 },
    { cx: 0, cy: -128, cz: -62, scale: 0.72, tiltX: 0.24, tiltY: 3.14, tiltZ: 0.0, appearStart: 8.7, appearEnd: 9.8, ringCount: 4 },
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
