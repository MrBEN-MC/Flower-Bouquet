import {
  THEMES,
  SHARED_COLORS,
  SURFACE_CHARS,
  MATRIX_TOKENS,
  FONT_SIZES,
} from "./themes.js";

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutBack(t) {
  const x = clamp(t, 0, 1);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function rgbStr(rgb) {
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

/**
 * Pre-renders monospace glyphs at quantized font sizes for each color role
 * so 8,000+ 3D points can be blitted at 60 FPS with drawImage.
 */
export function buildSpriteAtlas(themeKey) {
  const theme = THEMES[themeKey] || THEMES.pink;
  const colorMap = {
    shadow: theme.shadow,
    core: theme.core,
    mid: theme.mid,
    outer: theme.outer,
    rim: theme.rim,
    petalBg: theme.petalBg,
    wrapHi: theme.wrapHi,
    wrapLo: theme.wrapLo,
    ribbonCream: SHARED_COLORS.ribbonCream,
    ribbonShade: SHARED_COLORS.ribbonShade,
    sparkleWarm: SHARED_COLORS.sparkleWarm,
    stemDark: SHARED_COLORS.stemDark,
    stemLight: SHARED_COLORS.stemLight,
  };

  const allChars = [...SURFACE_CHARS, ...MATRIX_TOKENS];
  const atlas = {};
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  for (const [role, rgb] of Object.entries(colorMap)) {
    atlas[role] = {};
    const color = rgbStr(rgb);
    const hasGlow =
      role === "rim" ||
      role === "sparkleWarm" ||
      role === "outer" ||
      role === "mid" ||
      role === "stemLight";

    for (let sIdx = 0; sIdx < FONT_SIZES.length; sIdx++) {
      const fontSize = FONT_SIZES[sIdx];
      const cell = Math.ceil((fontSize + 8) * dpr);
      const sheet = document.createElement("canvas");
      sheet.width = cell * allChars.length;
      sheet.height = cell;
      const sctx = sheet.getContext("2d");

      sctx.scale(dpr, dpr);
      sctx.font = `600 ${fontSize}px "JetBrains Mono", "SF Mono", "Fira Code", monospace`;
      sctx.textAlign = "center";
      sctx.textBaseline = "middle";
      sctx.fillStyle = color;

      if (hasGlow) {
        sctx.shadowColor = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${role === "rim" || role === "sparkleWarm" ? 0.75 : 0.45})`;
        sctx.shadowBlur = fontSize * (role === "rim" || role === "sparkleWarm" ? 0.65 : 0.38);
      }

      const logicalCell = cell / dpr;
      for (let c = 0; c < allChars.length; c++) {
        sctx.fillText(
          allChars[c],
          c * logicalCell + logicalCell * 0.5,
          logicalCell * 0.52
        );
      }

      atlas[role][sIdx] = { sheet, cellPx: cell, logicalCell };
    }
  }

  const charIndex = {};
  allChars.forEach((ch, i) => {
    charIndex[ch] = i;
  });

  return { atlas, charIndex, theme };
}

export class BouquetRenderer {
  constructor(canvas, scene) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.scene = scene;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.projected = new Array(scene.points.length);
    this.setTheme("pink");
  }

  setTheme(themeKey) {
    this.themeKey = themeKey;
    const built = buildSpriteAtlas(themeKey);
    this.atlas = built.atlas;
    this.charIndex = built.charIndex;
    this.theme = built.theme;
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
  }

  render(tSec, cameraState, config) {
    const { ctx, width, height, dpr, scene, theme } = this;
    if (width === 0 || height === 0) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Pure black background
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, width, height);

    // Subtle radial aura behind the bouquet
    const auraGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.42,
      10,
      width * 0.5,
      height * 0.44,
      Math.min(width, height) * 0.52
    );
    auraGrad.addColorStop(0, theme.glowCss);
    auraGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = auraGrad;
    ctx.fillRect(0, 0, width, height);

    // Camera timeline: 0..3.4s macro pullback from central rose to full bouquet
    const pullT = easeInOutCubic((tSec - 0.35) / 2.9);
    const baseScale = Math.min(width / 520, height / 760);
    const macroZoom = 2.45 * (1 - pullT) + 1.0 * pullT;
    const zoom = macroZoom * cameraState.zoom * baseScale;

    // Focus shifts from hero rose (-102) to bouquet center (22)
    const focusY = scene.heroCenter.y * (1 - pullT) + 22 * pullT;

    // Gentle living idle sway + user orbit
    const idleYaw = Math.sin(tSec * 0.48) * 0.12;
    const idlePitch = Math.sin(tSec * 0.33) * 0.04;
    const yaw = cameraState.yaw + idleYaw;
    const pitch = cameraState.pitch + idlePitch;

    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    const cosX = Math.cos(pitch), sinX = Math.sin(pitch);

    const camZ = 900;
    const focal = 1085 * zoom;
    const cxScreen = width * 0.5;
    const cyScreen = height * 0.5;

    // Project all active 3D points
    let count = 0;
    const pts = scene.points;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      let wx = p.x;
      let wy = p.y;
      let wz = p.z;
      let alphaMul = 1;

      if (p.kind === "rose") {
        // Bud-to-bloom interpolation:
        // Hero rose (index 0) starts as a tight bud and blooms open 0.3s..3.6s
        // Outer roses appear as buds and unfurl over 1.6s
        let bloomT;
        if (p.roseIndex === 0) {
          bloomT = easeInOutCubic((tSec - 0.3) / 3.3);
          wx = p.bx + (p.x - p.bx) * bloomT;
          wy = p.by + (p.y - p.by) * bloomT;
          wz = p.bz + (p.z - p.bz) * bloomT;
        } else {
          if (tSec < p.appearStart) continue;
          const prog = clamp(
            (tSec - p.appearStart) / (p.appearEnd - p.appearStart),
            0,
            1
          );
          const s = easeOutBack(prog);
          bloomT = easeInOutCubic((tSec - (p.appearStart + 0.35)) / 1.55);
          const tx = p.bx + (p.x - p.bx) * bloomT;
          const ty = p.by + (p.y - p.by) * bloomT;
          const tz = p.bz + (p.z - p.bz) * bloomT;
          wx = p.ox + (tx - p.ox) * s;
          wy = p.oy + (ty - p.oy) * s;
          wz = p.oz + (tz - p.oz) * s;
          alphaMul = easeOutCubic(prog);
        }
      } else if (p.kind === "body" || p.kind === "ribbon") {
        if (tSec < p.appearStart) continue;
        const prog = clamp(
          (tSec - p.appearStart) / (p.appearEnd - p.appearStart),
          0,
          1
        );
        alphaMul = easeOutCubic(prog);
      }

      // Shift around focusY and apply orbit rotation
      const py = wy - focusY;
      const rx = wx * cosY + wz * sinY;
      const rz1 = -wx * sinY + wz * cosY;
      const ry = py * cosX - rz1 * sinX;
      const rz = py * sinX + rz1 * cosX;

      const depth = camZ - rz;
      if (depth <= 120) continue;

      const persp = focal / depth;
      const sx = cxScreen + rx * persp;
      const sy = cyScreen + ry * persp;

      // Cull offscreen
      if (sx < -30 || sx > width + 30 || sy < -30 || sy > height + 30) continue;

      // Quantized sprite size index
      const desiredSize = 9.5 * p.sizeBias * persp;
      let sIdx = 0;
      for (let k = 0; k < FONT_SIZES.length; k++) {
        if (desiredSize >= FONT_SIZES[k]) sIdx = k;
      }

      let role = p.colorRole;
      let finalAlpha = p.alpha * alphaMul;
      if (p.twinkle) {
        const tw = 0.5 + 0.5 * Math.sin(tSec * 4.5 + p.phase);
        if (tw > 0.88) role = "sparkleWarm";
        finalAlpha = Math.min(0.98, finalAlpha * (0.75 + 0.35 * tw));
      }

      this.projected[count++] = {
        sx,
        sy,
        depth,
        sIdx,
        role,
        charIdx: this.charIndex[p.char] ?? 0,
        alpha: finalAlpha,
      };
    }

    // Back-to-front depth sort
    const active = this.projected.slice(0, count);
    active.sort((a, b) => b.depth - a.depth);

    // Draw sprites
    for (let i = 0; i < count; i++) {
      const item = active[i];
      const bucket = this.atlas[item.role]?.[item.sIdx];
      if (!bucket) continue;

      ctx.globalAlpha = item.alpha;
      const { sheet, cellPx, logicalCell } = bucket;
      const srcX = item.charIdx * cellPx;
      ctx.drawImage(
        sheet,
        srcX,
        0,
        cellPx,
        cellPx,
        item.sx - logicalCell * 0.5,
        item.sy - logicalCell * 0.5,
        logicalCell,
        logicalCell
      );
    }

    // Draw hanging gift tag ("for you") in 3D space once materialized
    if (tSec >= 1.9) {
      const tagAlpha = easeOutCubic((tSec - 1.9) / 1.4);
      const tc = scene.tagCenter;
      const py = tc.y - focusY;
      const rx = tc.x * cosY + tc.z * sinY;
      const rz1 = -tc.x * sinY + tc.z * cosY;
      const ry = py * cosX - rz1 * sinX;
      const rz = py * sinX + rz1 * cosX;
      const depth = camZ - rz;
      if (depth > 120) {
        const persp = focal / depth;
        const tx = cxScreen + rx * persp;
        const ty = cyScreen + ry * persp;
        this.drawGiftTag(ctx, tx, ty, persp, tagAlpha, config.recipientName);
      }
    }

    // Draw drifting ambient petals
    this.drawDriftingPetals(ctx, tSec, focusY, cosY, sinY, cosX, sinX, camZ, focal, cxScreen, cyScreen);

    // Draw typewriter opening & closing text
    ctx.globalAlpha = 1;
    this.drawOverlayText(ctx, tSec, width, height, config);

    ctx.restore();
  }

  drawGiftTag(ctx, x, y, persp, alpha, recipientName) {
    const label = (recipientName || "for you Manike ❤️").slice(0, 30);
    const fontSize = Math.max(9, Math.round(12 * persp));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(0.42);
    ctx.globalAlpha = alpha * 0.92;

    ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;
    const textW = ctx.measureText(label).width;
    const padX = Math.max(12, 16 * persp);
    const boxW = Math.max(66 * persp, textW + padX * 2);
    const boxH = 26 * persp;

    // Dark translucent tag card
    ctx.fillStyle = "rgba(10, 10, 14, 0.84)";
    ctx.strokeStyle = "rgba(255, 243, 232, 0.72)";
    ctx.lineWidth = Math.max(1, 1.2 * persp);
    ctx.beginPath();
    ctx.roundRect(-boxW * 0.5, -boxH * 0.5, boxW, boxH, 4 * persp);
    ctx.fill();
    ctx.stroke();

    // Small eyelet hole on left
    ctx.beginPath();
    ctx.arc(-boxW * 0.5 + 8 * persp, 0, 2.2 * persp, 0, Math.PI * 2);
    ctx.stroke();

    // Recipient label
    ctx.fillStyle = rgbStr(this.theme.text);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 3 * persp, 0.5);
    ctx.restore();
  }

  drawDriftingPetals(ctx, tSec, focusY, cosY, sinY, cosX, sinX, camZ, focal, cxScreen, cyScreen) {
    const petals = this.scene.driftingPetals;
    const role = "mid";

    for (let i = 0; i < petals.length; i++) {
      const dp = petals[i];
      const yWrap = ((dp.baseY + tSec * dp.speedY + 240) % 480) - 240;
      const wx = dp.baseX + Math.sin(tSec * dp.swayFreq + dp.phase) * dp.swayAmp;
      const wy = yWrap;
      const wz = dp.baseZ + Math.cos(tSec * dp.swayFreq * 0.8 + dp.phase) * dp.swayAmp * 0.6;

      const py = wy - focusY;
      const rx = wx * cosY + wz * sinY;
      const rz1 = -wx * sinY + wz * cosY;
      const ry = py * cosX - rz1 * sinX;
      const rz = py * sinX + rz1 * cosX;

      const depth = camZ - rz;
      if (depth <= 120) continue;

      const persp = focal / depth;
      const sx = cxScreen + rx * persp;
      const sy = cyScreen + ry * persp;

      const bucket = this.atlas[role]?.[2];
      if (!bucket) continue;

      const { sheet, cellPx, logicalCell } = bucket;
      ctx.globalAlpha = 0.55;
      for (let j = 0; j < dp.chars.length; j++) {
        const a = j * 0.9 + tSec * dp.rotSpeed;
        const ox = Math.cos(a) * (j * 1.6) * dp.scale * persp;
        const oy = Math.sin(a) * (j * 1.2) * dp.scale * persp;
        const charIdx = this.charIndex[dp.chars[j]] ?? 0;
        ctx.drawImage(
          sheet,
          charIdx * cellPx,
          0,
          cellPx,
          cellPx,
          sx + ox - logicalCell * 0.5,
          sy + oy - logicalCell * 0.5,
          logicalCell,
          logicalCell
        );
      }
    }
  }

  drawOverlayText(ctx, tSec, width, height, config) {
    const textColor = rgbStr(this.theme.text);
    const heartColor = rgbStr(this.theme.heart);
    const isCompact = width < 520;
    const fontSize = isCompact ? 15 : 19;

    ctx.font = `400 ${fontSize}px "JetBrains Mono", "SF Mono", monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Opening text: types out 2.0s .. 4.0s
    if (tSec >= 2.0 && config.openingText) {
      const progress = clamp((tSec - 2.0) / 1.9, 0, 1);
      const count = Math.floor(progress * config.openingText.length);
      const shown = config.openingText.slice(0, count);
      const showCursor = progress < 1 && Math.floor(tSec * 6) % 2 === 0;
      const topY = Math.max(44, height * 0.085);

      ctx.fillStyle = textColor;
      ctx.shadowColor = "rgba(255,255,255,0.25)";
      ctx.shadowBlur = 8;
      ctx.fillText(shown + (showCursor ? "|" : ""), width * 0.5, topY);
      ctx.shadowBlur = 0;
    }

    // Closing text: types out 10.5s .. 13.6s + glowing heart
    if (tSec >= 10.5 && config.closingText) {
      const progress = clamp((tSec - 10.5) / 2.2, 0, 1);
      const count = Math.floor(progress * config.closingText.length);
      const shown = config.closingText.slice(0, count);
      const showCursor = progress < 1 && Math.floor(tSec * 6) % 2 === 0;
      const botY = height - Math.max(76, height * 0.11);

      ctx.fillStyle = textColor;
      const textWidth = ctx.measureText(shown).width;
      ctx.fillText(shown + (showCursor ? "|" : ""), width * 0.5 - (progress >= 1 ? 10 : 0), botY);

      if (progress >= 1) {
        const pulse = 1 + 0.12 * Math.sin(tSec * 4.2);
        ctx.save();
        ctx.translate(width * 0.5 + textWidth * 0.5 + 8, botY);
        ctx.scale(pulse, pulse);
        ctx.fillStyle = heartColor;
        ctx.shadowColor = heartColor;
        ctx.shadowBlur = 14;
        ctx.fillText("♥", 0, 0);
        ctx.restore();
      }
    }
  }
}
