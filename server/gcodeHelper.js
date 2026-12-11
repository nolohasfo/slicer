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
