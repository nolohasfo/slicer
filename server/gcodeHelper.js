import fs from 'fs';

/**
 * Full JS port of /slice's gcode_helper.py:
 * - analyzeGcode: filament weight (g), length (m), layers, est. time, print/travel speeds, temps, bounds, and pre-print verification
 * - retempGcode: safely update Layer 1 & printing nozzle/bed temperatures
 * - speedupGcode: scale XY print/travel speeds while protecting Layer 1, optional M204 acceleration & nozzle temp bump
 */

export const FILAMENT_DENSITY = {
  PLA: 1.24,
  'PLA+': 1.24,
  SILK: 1.24,
  PETG: 1.27,
  ABS: 1.04,
  ASA: 1.07,
  TPU: 1.21,
  NYLON: 1.14,
  PA: 1.14,
};

const COORD_RE = /([XYZEF])(-?(?:\d+(?:\.\d*)?|\.\d+))/g;
const TEMP_RE = /^(M104|M109|M140|M190)\b([^;]*)(;.*)?$/i;
const S_PARAM_RE = /\bS(\d+(?:\.\d+)?)/i;
const F_PARAM_RE = /\bF(\d+(?:\.\d+)?)/i;

export function formatDuration(seconds) {
  const secs = Math.max(0, Math.round(seconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

function parseCoords(upper) {
  const coords = {};
  COORD_RE.lastIndex = 0;
  let m;
  while ((m = COORD_RE.exec(upper)) !== null) {
    coords[m[1]] = parseFloat(m[2]);
  }
  return coords;
}

export function analyzeGcode(filePath, options = {}) {
  const filament = (options.filament || 'PLA').toUpperCase();
  const diameter = options.diameter || 1.75;
  const bedX = options.bedX || 220;
  const bedY = options.bedY || 220;
  const bedZ = options.bedZ || 250;
  const density = FILAMENT_DENSITY[filament] || 1.24;

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);

  let absXyz = true;
  let absE = true;
  let curX = 0, curY = 0, curZ = 0, curE = 0;
  let curF = 1800; // 30 mm/s
  let relEAcc = 0;
  let totalEMm = 0;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let layers = 0;
  const nozzleTemps = [];
  const bedTemps = [];
  let minPrintSpd = Infinity, maxPrintSpd = 0, sumPrintSpd = 0, countPrintSpd = 0;
  let maxTravelSpd = 0;
  let estSeconds = 0;
  let slicerTime = null;
  let slicerWeightG = null;
  let hasHotendOff = false;
  let hasBedOff = false;
  let hasFanOff = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;

    if (line.startsWith(';LAYER:') || line.startsWith(';LAYER_CHANGE')) {
      layers++;
    } else if (line.startsWith(';TIME:') && !slicerTime) {
      const val = parseFloat(line.split(':')[1]);
      if (!Number.isNaN(val)) slicerTime = formatDuration(val);
    } else if (line.toLowerCase().includes('estimated printing time') && line.includes('=') && !slicerTime) {
      slicerTime = line.split('=')[1].trim();
    } else if (line.toLowerCase().includes('total filament used [g]') && line.includes('=')) {
      const val = parseFloat(line.split('=')[1]);
      if (!Number.isNaN(val)) slicerWeightG = val;
    }

    const code = line.split(';')[0].trim();
    if (!code) continue;
    const upper = code.toUpperCase();

    if (upper.startsWith('G90')) {
      absXyz = true;
    } else if (upper.startsWith('G91')) {
      absXyz = false;
    } else if (upper.startsWith('M82')) {
      if (!absE) {
        totalEMm += Math.max(0, relEAcc);
        relEAcc = 0;
      }
      absE = true;
    } else if (upper.startsWith('M83')) {
      if (absE) {
        totalEMm += Math.max(0, curE);
        curE = 0;
      }
      absE = false;
    } else if (upper.startsWith('G92')) {
      const coords = parseCoords(upper);
      if ('X' in coords) curX = coords.X;
      if ('Y' in coords) curY = coords.Y;
      if ('Z' in coords) curZ = coords.Z;
      if ('E' in coords) {
        if (absE) {
          totalEMm += Math.max(0, curE);
          curE = coords.E;
        } else {
          totalEMm += Math.max(0, relEAcc);
          relEAcc = 0;
        }
      }
    } else if (upper.startsWith('M104') || upper.startsWith('M109')) {
      const m = S_PARAM_RE.exec(upper);
      if (m) {
        const t = parseFloat(m[1]);
        if (t === 0) hasHotendOff = true;
        else if (t > 0 && !nozzleTemps.includes(t)) nozzleTemps.push(t);
      }
    } else if (upper.startsWith('M140') || upper.startsWith('M190')) {
      const m = S_PARAM_RE.exec(upper);
      if (m) {
        const t = parseFloat(m[1]);
        if (t === 0) hasBedOff = true;
        else if (t > 0 && !bedTemps.includes(t)) bedTemps.push(t);
      }
    } else if (upper.startsWith('M106') && /\bS0(\.0+)?\b/.test(upper)) {
      hasFanOff = true;
    } else if (upper.startsWith('M107')) {
      hasFanOff = true;
    } else if (upper.startsWith('G0 ') || upper.startsWith('G1 ')) {
      const coords = parseCoords(upper);
      if ('F' in coords && coords.F > 0) curF = coords.F;

      let nx = 'X' in coords ? coords.X : (absXyz ? curX : 0);
      let ny = 'Y' in coords ? coords.Y : (absXyz ? curY : 0);
      let nz = 'Z' in coords ? coords.Z : (absXyz ? curZ : 0);
      if (!absXyz) {
        nx += curX;
        ny += curY;
        nz += curZ;
      }

      const dx = nx - curX, dy = ny - curY, dz = nz - curZ;
      const dist = Math.hypot(dx, dy, dz);

      let isExtruding = false;
      let de = 0;
      if ('E' in coords) {
        if (absE) {
          de = coords.E - curE;
          if (de > 0) isExtruding = true;
          curE = coords.E;
        } else {
          de = coords.E;
          relEAcc += coords.E;
          if (coords.E > 0 && ('X' in coords || 'Y' in coords)) isExtruding = true;
        }
      }

      const moveDist = dist > 0 ? dist : Math.abs(de);
      if (moveDist > 0 && curF > 0) {
        estSeconds += moveDist / (curF / 60);
        if (dist > 0.01) {
          const spd = curF / 60;
          if (isExtruding) {
            if (spd < minPrintSpd) minPrintSpd = spd;
            if (spd > maxPrintSpd) maxPrintSpd = spd;
            sumPrintSpd += spd;
            countPrintSpd++;
          } else if (spd > maxTravelSpd) {
            maxTravelSpd = spd;
          }
        }
      }

      curX = nx; curY = ny; curZ = nz;
      if (isExtruding) {
        if (curX < minX) minX = curX;
        if (curX > maxX) maxX = curX;
        if (curY < minY) minY = curY;
        if (curY > maxY) maxY = curY;
      }
      if ('Z' in coords && curZ >= 0) {
        if (curZ < minZ) minZ = curZ;
        if (curZ > maxZ) maxZ = curZ;
      }
    }
  }

  totalEMm += Math.max(0, absE ? curE : relEAcc);
  const radiusCm = (diameter / 2) / 10;
  const lengthCm = totalEMm / 10;
  const volumeCm3 = Math.PI * radiusCm * radiusCm * lengthCm;
  const calcGrams = volumeCm3 * density;
  const grams = slicerWeightG != null ? slicerWeightG : calcGrams;

  const hasBounds = minX !== Infinity;
  const boundsOk = !hasBounds
    ? false
    : minX >= 0 && maxX <= bedX + 0.5 && minY >= 0 && maxY <= bedY + 0.5 && (maxZ === -Infinity || maxZ <= bedZ + 0.5);

  return {
    filament,
    diameter,
    density,
    filamentLengthM: +(totalEMm / 1000).toFixed(2),
    filamentWeightG: +grams.toFixed(1),
    layers,
    estSeconds: Math.round(estSeconds),
    estTimeFormatted: formatDuration(estSeconds),
    slicerTime,
    printSpeed: countPrintSpd
      ? {
          min: Math.round(minPrintSpd),
          max: Math.round(maxPrintSpd),
          avg: Math.round(sumPrintSpd / countPrintSpd),
        }
      : null,
    travelSpeedMax: Math.round(maxTravelSpd),
    nozzleTemps,
    bedTemps,
    bounds: hasBounds
      ? {
          minX: +minX.toFixed(1),
          maxX: +maxX.toFixed(1),
          minY: +minY.toFixed(1),
          maxY: +maxY.toFixed(1),
          maxZ: maxZ === -Infinity ? 0 : +maxZ.toFixed(2),
          width: +(maxX - minX).toFixed(1),
          depth: +(maxY - minY).toFixed(1),
        }
      : null,
    checks: {
      bedBoundsOk: boundsOk,
      tempsPresent: nozzleTemps.length > 0 && bedTemps.length > 0,
      safeEndGcode: hasHotendOff && hasBedOff && hasFanOff,
      hasHotendOff,
      hasBedOff,
      hasFanOff,
    },
  };
}

export function retempGcode(inPath, outPath, { nozzle, bed, firstNozzle, firstBed }) {
  const fn = firstNozzle ?? nozzle;
  const fb = firstBed ?? bed;
  const lines = fs.readFileSync(inPath, 'utf8').split(/\r?\n/);

  let layerIdx = 0;
  let changedLines = 0;
  const outLines = [];

  for (const raw of lines) {
    const stripped = raw.trim();
    if (stripped.startsWith(';LAYER:')) {
      const parsed = parseInt(stripped.split(':')[1], 10);
      layerIdx = Number.isNaN(parsed) ? layerIdx + 1 : parsed;
    } else if (stripped.startsWith(';LAYER_CHANGE')) {
      layerIdx++;
    }

    const m = TEMP_RE.exec(stripped);
    if (m) {
      const cmd = m[1].toUpperCase();
      const params = m[2];
      const comment = m[3] || '';
      const sm = S_PARAM_RE.exec(params);
      if (sm && parseFloat(sm[1]) > 0) {
        const target = cmd === 'M104' || cmd === 'M109'
          ? (layerIdx <= 1 ? fn : nozzle)
          : (layerIdx <= 1 ? fb : bed);
        const newParams = params.replace(S_PARAM_RE, `S${target}`);
        outLines.push(`${cmd}${newParams}${comment}`);
        changedLines++;
        continue;
      }
    }
    outLines.push(raw);
  }

  fs.writeFileSync(outPath, outLines.join('\n'), 'utf8');
  return { changedLines, firstNozzle: fn, firstBed: fb, nozzle, bed };
}

export function speedupGcode(inPath, outPath, {
  factor = 1.25,
  maxPrintMms = 150,
  maxTravelMms = 250,
  keepFirstLayer = true,
  accel = null,
  nozzleBump = 0,
}) {
  if (factor <= 0) throw new Error('Speed factor must be > 0');

  const before = analyzeGcode(inPath);
  const lines = fs.readFileSync(inPath, 'utf8').split(/\r?\n/);

  let absE = true;
  let curE = 0;
  let layerIdx = 0;
  let seenLayer = false;
  let accelInjected = false;
  let scaledMoves = 0;
  let bumpedTemps = 0;
  const outLines = [];

  const maxPrintF = maxPrintMms * 60;
  const maxTravelF = maxTravelMms * 60;

  for (const raw of lines) {
    const stripped = raw.trim();
    if (stripped.startsWith(';LAYER:')) {
      seenLayer = true;
      const parsed = parseInt(stripped.split(':')[1], 10);
      layerIdx = Number.isNaN(parsed) ? layerIdx + 1 : parsed;
    } else if (stripped.startsWith(';LAYER_CHANGE')) {
      seenLayer = true;
      layerIdx++;
    }

    const code = stripped.split(';')[0].trim();
    const upper = code.toUpperCase();

    if (upper.startsWith('M82')) absE = true;
    else if (upper.startsWith('M83')) absE = false;
    else if (upper.startsWith('G92')) {
      const coords = parseCoords(upper);
      if ('E' in coords && absE) curE = coords.E;
    }

    const inFirstLayer = !seenLayer || layerIdx <= 1;

    if (accel && !accelInjected && seenLayer && layerIdx >= 2) {
      outLines.push(`M204 P${accel} T${accel} ; Speedup acceleration`);
      accelInjected = true;
    }

    if (nozzleBump !== 0 && seenLayer && layerIdx >= 2) {
      const tm = TEMP_RE.exec(stripped);
      if (tm && (tm[1].toUpperCase() === 'M104' || tm[1].toUpperCase() === 'M109')) {
        const sm = S_PARAM_RE.exec(tm[2]);
        if (sm && parseFloat(sm[1]) > 0) {
          const newT = Math.round(parseFloat(sm[1]) + nozzleBump);
          const newParams = tm[2].replace(S_PARAM_RE, `S${newT}`);
          outLines.push(`${tm[1].toUpperCase()}${newParams}${tm[3] || ''}`);
          bumpedTemps++;
          continue;
        }
      }
    }

    if (upper.startsWith('G0 ') || upper.startsWith('G1 ')) {
      const coords = parseCoords(upper);
      let isExtruding = false;
      if ('E' in coords) {
        if (absE) {
          if (coords.E > curE && ('X' in coords || 'Y' in coords)) isExtruding = true;
          curE = coords.E;
        } else {
          if (coords.E > 0 && ('X' in coords || 'Y' in coords)) isExtruding = true;
        }
      }

      const hasXY = 'X' in coords || 'Y' in coords;
      if (hasXY && 'F' in coords && !(keepFirstLayer && inFirstLayer)) {
        const oldF = coords.F;
        if (oldF > 0) {
          const capF = isExtruding ? maxPrintF : maxTravelF;
          const newF = Math.min(oldF * factor, capF);
          if (newF > oldF || factor < 1.0) {
            const semiIdx = raw.indexOf(';');
            const codePart = semiIdx >= 0 ? raw.slice(0, semiIdx) : raw;
            const commentPart = semiIdx >= 0 ? raw.slice(semiIdx) : '';
            const newCode = codePart.replace(F_PARAM_RE, `F${Math.round(newF)}`);
            outLines.push(`${newCode}${commentPart}`);
            scaledMoves++;
            continue;
          }
        }
      }
    }

    outLines.push(raw);
  }

  fs.writeFileSync(outPath, outLines.join('\n'), 'utf8');
  const after = analyzeGcode(outPath);
  const savedPct = before.estSeconds > 0
    ? +(((before.estSeconds - after.estSeconds) / before.estSeconds) * 100).toFixed(1)
    : 0;

  return {
    scaledMoves,
    accelInjected,
    bumpedTemps,
    beforeTime: before.estTimeFormatted,
    afterTime: after.estTimeFormatted,
    savedPct,
  };
}

/**
 * Inject AMS Multi-Color toolchanges (T0..T3 for Bambu Lab A1/A1 Mini, or M600 for Creality)
 * based on Z-height color bands painted in the web UI.
 */
export function injectAmsColorChanges(filePath, { bands = [], supportsAms = false, slots = [] } = {}) {
  if (!bands || !bands.length) return { toolChanges: 0 };

  const sortedBands = [...bands].sort((a, b) => Number(a.minZ) - Number(b.minZ));
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

  const header = [
    `; === AMS MULTI-COLOR SYSTEM (Mikon Slicer - julio gak sengaja ngepromt bikin ini) ===`,
    ...sortedBands.map((b, i) => {
      const slotInfo = slots.find((s) => s.slot === b.slot);
      return `; Color Band ${i + 1}: Z >= ${b.minZ}mm -> Slot ${b.slot + 1} (${slotInfo?.name || 'Color'} ${slotInfo?.color || ''})`;
    }),
  ];

  const outLines = [...header];
  let curZ = 0;
  let activeSlot = sortedBands[0]?.slot ?? 0;
  let toolChanges = 0;
  let startedPrinting = false;

  for (const raw of lines) {
    const stripped = raw.trim();
    const code = stripped.split(';')[0].trim();
    const upper = code.toUpperCase();

    if (stripped.startsWith(';LAYER_CHANGE') || stripped.startsWith(';LAYER:')) {
      startedPrinting = true;
    }

    if (upper.startsWith('G0 ') || upper.startsWith('G1 ')) {
      const coords = parseCoords(upper);
      if ('Z' in coords && coords.Z >= 0) {
        curZ = coords.Z;
      }
    }

    if (startedPrinting && curZ > 0) {
      // Determine target slot for current Z
      let targetSlot = sortedBands[0].slot;
      for (const b of sortedBands) {
        if (curZ >= Number(b.minZ) - 0.01) {
          targetSlot = b.slot;
        }
      }
      if (targetSlot !== activeSlot) {
        const slotInfo = slots.find((s) => s.slot === targetSlot);
        if (supportsAms) {
          outLines.push(`; AMS Toolchange at Z=${curZ.toFixed(2)}mm -> Slot ${targetSlot + 1} (${slotInfo?.color || ''})`);
          outLines.push(`T${targetSlot} ; Bambu AMS Slot ${targetSlot + 1}`);
        } else {
          outLines.push(`; Filament Color Change at Z=${curZ.toFixed(2)}mm -> Slot ${targetSlot + 1} (${slotInfo?.color || ''})`);
          outLines.push(`;TOOL:${targetSlot}`);
          outLines.push(`M600 ; Pause & Change Filament to Slot ${targetSlot + 1}`);
        }
        activeSlot = targetSlot;
        toolChanges++;
      }
    }

    outLines.push(raw);
  }

  fs.writeFileSync(filePath, outLines.join('\n'), 'utf8');
  return { toolChanges };
}

/**
 * Non-Planar System post-processor:
 * Applies smooth, nozzle-clearance-safe 3D non-planar Z contouring on upper/top surface layers
 * to reduce stair-stepping while keeping slope strictly within maxAngleDeg.
 */
export function applyNonPlanarGcode(filePath, { amplitude = 0.4, maxAngleDeg = 12, startPct = 70 } = {}) {
  const amp = Math.max(0.1, Math.min(1.5, Number(amplitude) || 0.4));
  const maxSlope = Math.tan((Math.max(3, Math.min(25, Number(maxAngleDeg) || 12)) * Math.PI) / 180);
  const startFrac = Math.max(0.2, Math.min(0.95, (Number(startPct) || 70) / 100));

  const stats = analyzeGcode(filePath);
  const maxZ = stats.bounds?.maxZ || 0;
  if (maxZ < 1.0) return { modifiedMoves: 0, maxZ };

  const minNonPlanarZ = maxZ * startFrac;
  const cx = stats.bounds ? (stats.bounds.minX + stats.bounds.maxX) / 2 : 110;
  const cy = stats.bounds ? (stats.bounds.minY + stats.bounds.maxY) / 2 : 110;
  const radius = Math.max(
    10,
    stats.bounds ? Math.hypot(stats.bounds.width, stats.bounds.depth) / 2 : 50
  );

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const outLines = [
    `; === NON-PLANAR SYSTEM ACTIVE (Mikon Slicer - julio gak sengaja ngepromt bikin ini) ===`,
    `; Non-Planar Amplitude: ${amp} mm | Max Slope: ${maxAngleDeg} deg | Active Z >= ${minNonPlanarZ.toFixed(2)} mm`,
  ];

  let absXyz = true;
  let absE = true;
  let curX = 0, curY = 0, curZ = 0, curE = 0;
  let lastModZ = 0;
  let modifiedMoves = 0;

  const computeNonPlanarZ = (x, y, baseZ) => {
    const progress = Math.min(1, Math.max(0, (baseZ - minNonPlanarZ) / Math.max(0.5, maxZ - minNonPlanarZ)));
    const distNorm = Math.min(1, Math.hypot(x - cx, y - cy) / radius);
    // Smooth cosine dome contour (peaks gently at center, blends cleanly at edges)
    const wave = Math.cos(distNorm * Math.PI * 0.5);
    return baseZ + amp * progress * wave;
  };

  for (const raw of lines) {
    const stripped = raw.trim();
    const code = stripped.split(';')[0].trim();
    const upper = code.toUpperCase();

    if (upper.startsWith('G90')) absXyz = true;
    else if (upper.startsWith('G91')) absXyz = false;
    else if (upper.startsWith('M82')) absE = true;
    else if (upper.startsWith('M83')) absE = false;
    else if (upper.startsWith('G92')) {
      const c = parseCoords(upper);
      if ('E' in c && absE) curE = c.E;
    }

    if (absXyz && (upper.startsWith('G0 ') || upper.startsWith('G1 '))) {
      const coords = parseCoords(upper);
      const nx = 'X' in coords ? coords.X : curX;
      const ny = 'Y' in coords ? coords.Y : curY;
      const nz = 'Z' in coords ? coords.Z : curZ;
      const isExtruding = 'E' in coords && (absE ? coords.E > curE : coords.E > 0);
      if ('E' in coords && absE) curE = coords.E;

      if (nz >= minNonPlanarZ && isExtruding && ('X' in coords || 'Y' in coords)) {
        const dxy = Math.hypot(nx - curX, ny - curY);
        let targetZ = computeNonPlanarZ(nx, ny, nz);
        // Clamp Z slope for nozzle clearance safety
        if (dxy > 0.05 && lastModZ > 0) {
          const maxDz = dxy * maxSlope;
          targetZ = Math.max(lastModZ - maxDz, Math.min(lastModZ + maxDz, targetZ));
        }
        targetZ = Math.max(0.2, targetZ);
        lastModZ = targetZ;

        const semiIdx = raw.indexOf(';');
        const codePart = semiIdx >= 0 ? raw.slice(0, semiIdx).trimEnd() : raw.trimEnd();
        const commentPart = semiIdx >= 0 ? ' ' + raw.slice(semiIdx) : '';
        const zStr = `Z${targetZ.toFixed(3)}`;
        const updatedCode = /\bZ-?(?:\d+(?:\.\d*)?|\.\d+)/i.test(codePart)
          ? codePart.replace(/\bZ-?(?:\d+(?:\.\d*)?|\.\d+)/i, zStr)
          : `${codePart} ${zStr}`;
        outLines.push(`${updatedCode}${commentPart}`);
        modifiedMoves++;
        curX = nx; curY = ny; curZ = nz;
        continue;
      }

      curX = nx; curY = ny; curZ = nz;
      if ('Z' in coords) lastModZ = nz;
    }

    outLines.push(raw);
  }

  fs.writeFileSync(filePath, outLines.join('\n'), 'utf8');
  return { modifiedMoves, minNonPlanarZ: +minNonPlanarZ.toFixed(2), maxZ, amplitude: amp, maxAngleDeg };
}

/**
 * Parse G-code into compact per-layer 3D line segments for interactive WebGL G-code preview.
 * Each segment: [x1, y1, z1, x2, y2, z2, type, tool]
 *   type: 0 = extrude, 1 = travel, 2 = support
 *   tool: 0..3 (AMS slot)
 */
export function extractGcodePreview(filePath, { maxSegments = 45000 } = {}) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);

  let absXyz = true;
  let absE = true;
  let curX = 0, curY = 0, curZ = 0, curE = 0;
  let curTool = 0;
  let isSupport = false;
  let hasNonPlanar = false;
  const toolsUsed = new Set([0]);

  const layers = [];
  let currentLayer = { index: 0, z: 0, segments: [] };
  let totalSegs = 0;

  for (const raw of lines) {
    const stripped = raw.trim();
    if (!stripped) continue;

    if (stripped.startsWith(';TYPE:')) {
      isSupport = stripped.toLowerCase().includes('support');
    } else if (stripped.startsWith(';TOOL:')) {
      const t = parseInt(stripped.split(':')[1], 10);
      if (!Number.isNaN(t)) {
        curTool = Math.max(0, Math.min(3, t));
        toolsUsed.add(curTool);
      }
    } else if (stripped.includes('NON-PLANAR SYSTEM ACTIVE')) {
      hasNonPlanar = true;
    } else if (stripped.startsWith(';LAYER:') || stripped.startsWith(';LAYER_CHANGE')) {
      if (currentLayer.segments.length > 0) {
        layers.push(currentLayer);
      }
      currentLayer = { index: layers.length, z: curZ, segments: [] };
    }

    const code = stripped.split(';')[0].trim();
    if (!code) continue;
    const upper = code.toUpperCase();

    if (/^T[0-3]\b/.test(upper)) {
      curTool = parseInt(upper[1], 10);
      toolsUsed.add(curTool);
      continue;
    }

    if (upper.startsWith('G90')) absXyz = true;
    else if (upper.startsWith('G91')) absXyz = false;
    else if (upper.startsWith('M82')) absE = true;
    else if (upper.startsWith('M83')) absE = false;
    else if (upper.startsWith('G92')) {
      const c = parseCoords(upper);
      if ('X' in c) curX = c.X;
      if ('Y' in c) curY = c.Y;
      if ('Z' in c) curZ = c.Z;
      if ('E' in c && absE) curE = c.E;
    } else if (upper.startsWith('G0 ') || upper.startsWith('G1 ')) {
      const c = parseCoords(upper);
      let nx = 'X' in c ? c.X : (absXyz ? curX : 0);
      let ny = 'Y' in c ? c.Y : (absXyz ? curY : 0);
      let nz = 'Z' in c ? c.Z : (absXyz ? curZ : 0);
      if (!absXyz) {
        nx += curX; ny += curY; nz += curZ;
      }

      let isExtruding = false;
      if ('E' in c) {
        if (absE) {
          if (c.E > curE) isExtruding = true;
          curE = c.E;
        } else if (c.E > 0) {
          isExtruding = true;
        }
      }

      const dist = Math.hypot(nx - curX, ny - curY, nz - curZ);
      if (dist > 0.05 && (nx !== curX || ny !== curY)) {
        if (Math.abs(nz - curZ) > 0.005 && isExtruding) hasNonPlanar = true;
        const type = isExtruding ? (isSupport ? 2 : 0) : 1;
        // Skip travel moves if we already have lots of segments
        if (type !== 1 || totalSegs < maxSegments * 0.5) {
          currentLayer.segments.push([
            +curX.toFixed(2),
            +curY.toFixed(2),
            +curZ.toFixed(2),
            +nx.toFixed(2),
            +ny.toFixed(2),
            +nz.toFixed(2),
            type,
            curTool,
          ]);
          totalSegs++;
        }
        if (currentLayer.z === 0 && nz > 0) currentLayer.z = +nz.toFixed(2);
      }

      curX = nx; curY = ny; curZ = nz;
    }
  }

  if (currentLayer.segments.length > 0) {
    layers.push(currentLayer);
  }

  // Downsample proportionally per layer if totalSegs exceeds maxSegments
  if (totalSegs > maxSegments) {
    const stride = Math.ceil(totalSegs / maxSegments);
    for (const layer of layers) {
      layer.segments = layer.segments.filter((seg, idx) => seg[6] !== 1 && idx % stride === 0);
    }
  }

  return {
    totalLayers: layers.length,
    maxZ: +curZ.toFixed(2),
    hasNonPlanar,
    toolsUsed: Array.from(toolsUsed).sort(),
    layers,
  };
}
