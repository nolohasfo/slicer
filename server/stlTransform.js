import fs from 'fs';

/**
 * Pure-JS Binary & ASCII STL parser, color extractor, lay-flat optimizer,
 * auto-brim/auto-support analyzer, multi-object bed combiner, and 2D multi-bed packer.
 */

function isBinaryStl(buf) {
  if (buf.length < 84) return false;
  const triCount = buf.readUInt32LE(80);
  const expectedLen = 84 + triCount * 50;
  if (expectedLen === buf.length) return true;
  const head = buf.subarray(0, Math.min(512, buf.length)).toString('utf8');
  if (head.trimStart().startsWith('solid') && head.includes('facet') && head.includes('vertex')) {
    return false;
  }
  return expectedLen <= buf.length;
}

export function parseStlWithColors(filePath) {
  const buf = fs.readFileSync(filePath);
  const triangles = [];
  const colorSet = new Set();

  if (isBinaryStl(buf)) {
    const triCount = buf.readUInt32LE(80);
    let offset = 84;
    for (let i = 0; i < triCount; i++) {
      if (offset + 50 > buf.length) break;
      const v1 = [buf.readFloatLE(offset + 12), buf.readFloatLE(offset + 16), buf.readFloatLE(offset + 20)];
      const v2 = [buf.readFloatLE(offset + 24), buf.readFloatLE(offset + 28), buf.readFloatLE(offset + 32)];
      const v3 = [buf.readFloatLE(offset + 36), buf.readFloatLE(offset + 40), buf.readFloatLE(offset + 44)];
      const attr = buf.readUInt16LE(offset + 48);
      // VisCAM / SolidView 15-bit RGB color (bit 15 = valid color flag)
      if ((attr & 0x8000) !== 0) {
        const r = Math.round((((attr >> 10) & 0x1f) / 31) * 255);
        const g = Math.round((((attr >> 5) & 0x1f) / 31) * 255);
        const b = Math.round(((attr & 0x1f) / 31) * 255);
        const hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
        colorSet.add(hex);
      }
      triangles.push([v1, v2, v3]);
      offset += 50;
    }
  } else {
    const text = buf.toString('utf8');
    const vertexRe = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/gi;
    let verts = [];
    let match;
    while ((match = vertexRe.exec(text)) !== null) {
      verts.push([parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])]);
      if (verts.length === 3) {
        triangles.push(verts);
        verts = [];
      }
    }
  }

  const detectedColors = Array.from(colorSet).slice(0, 8);
  return {
    triangles,
    hasEmbeddedColors: detectedColors.length > 1,
    detectedColors,
  };
}

export function parseStl(filePath) {
  return parseStlWithColors(filePath).triangles;
}

export function computeBounds(triangles) {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const tri of triangles) {
    for (const [x, y, z] of tri) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
  }

  if (minX === Infinity) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0, sizeX: 0, sizeY: 0, sizeZ: 0, triangles: 0 };
  }

  return {
    minX, maxX, minY, maxY, minZ, maxZ,
    sizeX: +(maxX - minX).toFixed(2),
    sizeY: +(maxY - minY).toFixed(2),
    sizeZ: +(maxZ - minZ).toFixed(2),
    triangles: triangles.length,
  };
}

export function rotatePoint([x, y, z], rxDeg, ryDeg, rzDeg) {
  let px = x, py = y, pz = z;

  if (rxDeg) {
    const r = (rxDeg * Math.PI) / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const ny = py * c - pz * s;
    const nz = py * s + pz * c;
    py = ny; pz = nz;
  }
  if (ryDeg) {
    const r = (ryDeg * Math.PI) / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const nx = px * c + pz * s;
    const nz = -px * s + pz * c;
    px = nx; pz = nz;
  }
  if (rzDeg) {
    const r = (rzDeg * Math.PI) / 180;
    const c = Math.cos(r), s = Math.sin(r);
    const nx = px * c - py * s;
    const ny = px * s + py * c;
    px = nx; py = ny;
  }

  return [px, py, pz];
}

function computeNormalAndArea(v1, v2, v3) {
  const ux = v2[0] - v1[0], uy = v2[1] - v1[1], uz = v2[2] - v1[2];
  const vx = v3[0] - v1[0], vy = v3[1] - v1[1], vz = v3[2] - v1[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (len === 0) return { normal: [0, 0, 1], area: 0 };
  return { normal: [nx / len, ny / len, nz / len], area: len * 0.5 };
}

export function transformTriangles(triangles, options = {}) {
  const {
    scaleX = 1,
    scaleY = 1,
    scaleZ = 1,
    rotateX = 0,
    rotateY = 0,
    rotateZ = 0,
    mirrorX = false,
  } = options;

  const origBounds = computeBounds(triangles);
  const cx = (origBounds.minX + origBounds.maxX) / 2;
  const cy = (origBounds.minY + origBounds.maxY) / 2;
  const cz = (origBounds.minZ + origBounds.maxZ) / 2;

  const transformed = triangles.map(([v1, v2, v3]) => {
    const mapVert = ([x, y, z]) => {
      const px = (x - cx) * scaleX * (mirrorX ? -1 : 1);
      const py = (y - cy) * scaleY;
      const pz = (z - cz) * scaleZ;
      return rotatePoint([px, py, pz], rotateX, rotateY, rotateZ);
    };
    const nv1 = mapVert(v1);
    const nv2 = mapVert(v2);
    const nv3 = mapVert(v3);
    return mirrorX ? [nv1, nv3, nv2] : [nv1, nv2, nv3];
  });

  const b = computeBounds(transformed);
  const offX = (b.minX + b.maxX) / 2;
  const offY = (b.minY + b.maxY) / 2;
  const offZ = b.minZ;

  for (const tri of transformed) {
    for (const v of tri) {
      v[0] -= offX;
      v[1] -= offY;
      v[2] -= offZ;
    }
  }

  return transformed;
}

/**
 * Analyze whether a mesh needs Support (steep overhangs > 45 deg) and/or Brim (small contact area or tall aspect ratio).
 */
export function analyzeMeshNeeds(triangles, options = {}) {
  const filamentId = String(options.filamentId || 'PLA').toUpperCase();
  const bounds = computeBounds(triangles);

  let totalArea = 0;
  let overhangArea = 0;
  let bottomContactArea = 0;
  let bMinX = Infinity, bMaxX = -Infinity, bMinY = Infinity, bMaxY = -Infinity;

  const minZ = bounds.minZ;
  const bottomTol = 0.45;
  const overhangZThreshold = minZ + 0.8;
  // Normal.z < -cos(45 deg) = -0.7071 means facing downward > 45 deg from vertical
  const overhangNzLimit = -0.7071;

  for (const [v1, v2, v3] of triangles) {
    const { normal, area } = computeNormalAndArea(v1, v2, v3);
    if (area <= 0) continue;
    totalArea += area;

    const triMinZ = Math.min(v1[2], v2[2], v3[2]);
    const triMaxZ = Math.max(v1[2], v2[2], v3[2]);

    if (triMaxZ <= minZ + bottomTol && normal[2] < -0.5) {
      bottomContactArea += area;
      for (const v of [v1, v2, v3]) {
        if (v[0] < bMinX) bMinX = v[0];
        if (v[0] > bMaxX) bMaxX = v[0];
        if (v[1] < bMinY) bMinY = v[1];
        if (v[1] > bMaxY) bMaxY = v[1];
      }
    } else if (triMinZ > overhangZThreshold && normal[2] < overhangNzLimit) {
      overhangArea += area;
    }
  }

  const overhangPct = totalArea > 0 ? +((overhangArea / totalArea) * 100).toFixed(1) : 0;
  const contactSpanX = bMinX === Infinity ? 0 : bMaxX - bMinX;
  const contactSpanY = bMinY === Infinity ? 0 : bMaxY - bMinY;
  const minContactSpan = Math.min(contactSpanX, contactSpanY);
  const aspectRatio = minContactSpan > 1 ? +(bounds.sizeZ / minContactSpan).toFixed(2) : 99;

  const needsSupport = overhangArea > 35 || overhangPct >= 3.5;
  const supportReason = needsSupport
    ? `Overhang ${overhangPct}% (${Math.round(overhangArea)} mm² > 45°)`
    : 'Tidak ada overhang curam';

  const warpFilament = ['ABS', 'ASA', 'NYLON', 'PA'].includes(filamentId);
  const smallBase = bottomContactArea < 350;
  const tallPart = aspectRatio > 2.2 && bounds.sizeZ > 30;
  const needsBrim = warpFilament || smallBase || tallPart;
  const recommendedBrimWidth = needsBrim ? (warpFilament || aspectRatio > 3.5 ? 8 : 5) : 0;

  let brimReason = 'Alas cukup lebar & stabil';
  if (warpFilament) brimReason = `Filamen ${filamentId} rawan warping`;
  else if (smallBase) brimReason = `Area kontak alas kecil (${Math.round(bottomContactArea)} mm²)`;
  else if (tallPart) brimReason = `Objek tinggi/ramping (rasio Z/alas ${aspectRatio}×)`;

  return {
    bounds,
    overhangAreaMm2: +overhangArea.toFixed(1),
    overhangPct,
    bottomContactAreaMm2: +bottomContactArea.toFixed(1),
    aspectRatio,
    needsSupport,
    supportReason,
    needsBrim,
    recommendedBrimWidth,
    brimReason,
  };
}

/**
 * Find the best orientation to "tidurkan" (lay flat) the object on the build plate:
 * Evaluates 6 axis orientations and picks the one with lowest Z height, largest bed contact, and least overhang.
 */
export function computeLayFlatRotation(triangles) {
  const candidates = [
    { rotateX: 0, rotateY: 0, rotateZ: 0 },
    { rotateX: 90, rotateY: 0, rotateZ: 0 },
    { rotateX: -90, rotateY: 0, rotateZ: 0 },
    { rotateX: 0, rotateY: 90, rotateZ: 0 },
    { rotateX: 0, rotateY: -90, rotateZ: 0 },
    { rotateX: 180, rotateY: 0, rotateZ: 0 },
  ];

  // Sample triangles if huge mesh so lay-flat calculation stays instant (<30ms)
  const step = Math.max(1, Math.floor(triangles.length / 6000));
  const sampled = step === 1 ? triangles : triangles.filter((_, i) => i % step === 0);

  let best = null;
  for (const cand of candidates) {
    const tr = transformTriangles(sampled, cand);
    const analysis = analyzeMeshNeeds(tr);
    const b = analysis.bounds;
    // Higher score = flatter (lower Z), larger bottom contact, smaller overhang
    const flatnessBonus = (Math.max(b.sizeX, b.sizeY) / Math.max(b.sizeZ, 1)) * 40;
    const contactBonus = Math.min(analysis.bottomContactAreaMm2, 4000) * 0.08;
    const overhangPenalty = analysis.overhangPct * 8;
    const score = flatnessBonus + contactBonus - overhangPenalty;

    if (!best || score > best.score) {
      best = {
        ...cand,
        score,
        sizeX: b.sizeX,
        sizeY: b.sizeY,
        sizeZ: b.sizeZ,
        analysis,
      };
    }
  }

  return best || { rotateX: 0, rotateY: 0, rotateZ: 0, sizeX: 0, sizeY: 0, sizeZ: 0 };
}

export function writeBinaryStl(triangles, outPath) {
  const buf = Buffer.alloc(84 + triangles.length * 50);
  buf.write('Mikon Slicer - julio gak sengaja ngepromt bikin ini', 0, 'ascii');
  buf.writeUInt32LE(triangles.length, 80);

  let offset = 84;
  for (const [v1, v2, v3] of triangles) {
    const { normal: [nx, ny, nz] } = computeNormalAndArea(v1, v2, v3);
    buf.writeFloatLE(nx, offset);
    buf.writeFloatLE(ny, offset + 4);
    buf.writeFloatLE(nz, offset + 8);

    buf.writeFloatLE(v1[0], offset + 12);
    buf.writeFloatLE(v1[1], offset + 16);
    buf.writeFloatLE(v1[2], offset + 20);

    buf.writeFloatLE(v2[0], offset + 24);
    buf.writeFloatLE(v2[1], offset + 28);
    buf.writeFloatLE(v2[2], offset + 32);

    buf.writeFloatLE(v3[0], offset + 36);
    buf.writeFloatLE(v3[1], offset + 40);
    buf.writeFloatLE(v3[2], offset + 44);

    buf.writeUInt16LE(0, offset + 48);
    offset += 50;
  }

  fs.writeFileSync(outPath, buf);
}

export function transformStl(inPath, outPath, options = {}) {
  const triangles = parseStl(inPath);
  const transformed = transformTriangles(triangles, options);
  writeBinaryStl(transformed, outPath);
  return computeBounds(transformed);
}

/**
 * Combine multiple positioned STL objects on a single bed into one binary STL ready for slicing.
 * posX / posY are offsets relative to bed center (0, 0).
 */
export function combinePlacedStls(placedItems, outPath) {
  const merged = [];
  for (const item of placedItems) {
    const tris = parseStl(item.filePath);
    const transformed = transformTriangles(tris, item.transform || {});
    const ox = Number(item.posX) || 0;
    const oy = Number(item.posY) || 0;
    for (const tri of transformed) {
      merged.push([
        [tri[0][0] + ox, tri[0][1] + oy, tri[0][2]],
        [tri[1][0] + ox, tri[1][1] + oy, tri[1][2]],
        [tri[2][0] + ox, tri[2][1] + oy, tri[2][2]],
      ]);
    }
  }
  writeBinaryStl(merged, outPath);
  return computeBounds(merged);
}

/**
 * 2D Shelf Bin Packing across 1 or multiple beds.
 * Returns updated placement list: { id, bedIndex, posX, posY, rotated90 }
 * where posX, posY are relative to bed center (0, 0).
 */
export function autoPackBeds(items, printer, { gap = 10, margin = 10, allowMultiBed = true } = {}) {
  const usableW = Math.max(20, printer.bedX - margin * 2);
  const usableH = Math.max(20, printer.bedY - margin * 2);

  // Sort largest footprint first for tighter packing
  const sorted = [...items].sort((a, b) => (b.sizeX * b.sizeY) - (a.sizeX * a.sizeY));

  const beds = []; // each bed: { shelves: [{ y, height, usedX }], placements: [] }
  const makeBed = () => ({ shelves: [], placements: [] });
  beds.push(makeBed());

  const tryPlaceOnBed = (bed, item) => {
    const orientations = [
      { w: item.sizeX, h: item.sizeY, rotZAdd: 0 },
      { w: item.sizeY, h: item.sizeX, rotZAdd: 90 },
    ];

    for (const ori of orientations) {
      if (ori.w > usableW || ori.h > usableH) continue;

      // Try existing shelves
      for (const shelf of bed.shelves) {
        if (ori.h <= shelf.height && shelf.usedX + (shelf.usedX > 0 ? gap : 0) + ori.w <= usableW) {
          const xStart = shelf.usedX + (shelf.usedX > 0 ? gap : 0);
          shelf.usedX = xStart + ori.w;
          const cx = -usableW / 2 + xStart + ori.w / 2;
          const cy = -usableH / 2 + shelf.y + ori.h / 2;
          const placement = {
            id: item.id,
            posX: +cx.toFixed(1),
            posY: +cy.toFixed(1),
            w: ori.w,
            h: ori.h,
            rotZAdd: ori.rotZAdd,
          };
          shelf.items.push(placement);
          bed.placements.push(placement);
          return true;
        }
      }

      // Open a new shelf
      const usedY = bed.shelves.reduce((acc, s) => acc + s.height + gap, 0);
      if (usedY + ori.h <= usableH) {
        const shelf = { y: usedY, height: ori.h, usedX: ori.w, items: [] };
        bed.shelves.push(shelf);
        const cx = -usableW / 2 + ori.w / 2;
        const cy = -usableH / 2 + shelf.y + ori.h / 2;
        const placement = {
          id: item.id,
          posX: +cx.toFixed(1),
          posY: +cy.toFixed(1),
          w: ori.w,
          h: ori.h,
          rotZAdd: ori.rotZAdd,
        };
        shelf.items.push(placement);
        bed.placements.push(placement);
        return true;
      }
    }
    return false;
  };

  const unplacedResults = [];
  for (const item of sorted) {
    let placed = false;
    for (let bIdx = 0; bIdx < beds.length; bIdx++) {
      if (tryPlaceOnBed(beds[bIdx], item)) {
        placed = true;
        break;
      }
    }

    if (!placed) {
      if (allowMultiBed) {
        const newBed = makeBed();
        beds.push(newBed);
        const bIdx = beds.length - 1;
        if (!tryPlaceOnBed(newBed, item)) {
          // Object itself exceeds single bed dimensions -> still center at (0, 0)
          unplacedResults.push({ id: item.id, bedIndex: bIdx, posX: 0, posY: 0, rotZAdd: 0, fits: false });
        }
      } else {
        unplacedResults.push({ id: item.id, bedIndex: 0, posX: 0, posY: 0, rotZAdd: 0, fits: false });
      }
    }
  }

  // Center-first layout: center each shelf row horizontally around X = 0
  // and center the combined vertical footprint of every bed around Y = 0
  const results = [];
  for (let bIdx = 0; bIdx < beds.length; bIdx++) {
    const bed = beds[bIdx];
    if (!bed.placements.length) continue;

    // 1. Center each shelf row in X
    for (const shelf of bed.shelves) {
      if (!shelf.items.length) continue;
      let rowMinX = Infinity, rowMaxX = -Infinity;
      for (const p of shelf.items) {
        rowMinX = Math.min(rowMinX, p.posX - p.w / 2);
        rowMaxX = Math.max(rowMaxX, p.posX + p.w / 2);
      }
      const rowMidX = (rowMinX + rowMaxX) / 2;
      for (const p of shelf.items) {
        p.posX = +(p.posX - rowMidX).toFixed(1);
      }
    }

    // 2. Center entire bed cluster in Y
    let minY = Infinity, maxY = -Infinity;
    for (const p of bed.placements) {
      minY = Math.min(minY, p.posY - p.h / 2);
      maxY = Math.max(maxY, p.posY + p.h / 2);
    }
    const midY = (minY + maxY) / 2;

    for (const p of bed.placements) {
      results.push({
        id: p.id,
        bedIndex: bIdx,
        posX: p.posX,
        posY: +(p.posY - midY).toFixed(1),
        rotZAdd: p.rotZAdd,
        fits: true,
      });
    }
  }

  results.push(...unplacedResults);
  return { bedCount: beds.length, placements: results };
}
