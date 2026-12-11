import fs from 'fs';

/**
 * Pure-JS Binary & ASCII STL parser, bounding box inspector, and geometry transformer.
 * Supports uniform/per-axis scale, X/Y/Z rotation (degrees), mirror, and auto-drop to Z=0.
 */

function isBinaryStl(buf) {
  if (buf.length < 84) return false;
  const triCount = buf.readUInt32LE(80);
  const expectedLen = 84 + triCount * 50;
  if (expectedLen === buf.length) return true;
  // Heuristic: if starts with "solid" and contains "facet normal" and "vertex", treat as ASCII
  const head = buf.subarray(0, Math.min(512, buf.length)).toString('utf8');
  if (head.trimStart().startsWith('solid') && head.includes('facet') && head.includes('vertex')) {
    return false;
  }
  return expectedLen <= buf.length;
}

export function parseStl(filePath) {
  const buf = fs.readFileSync(filePath);
  const triangles = [];

  if (isBinaryStl(buf)) {
    const triCount = buf.readUInt32LE(80);
    let offset = 84;
    for (let i = 0; i < triCount; i++) {
      if (offset + 50 > buf.length) break;
      const v1 = [buf.readFloatLE(offset + 12), buf.readFloatLE(offset + 16), buf.readFloatLE(offset + 20)];
      const v2 = [buf.readFloatLE(offset + 24), buf.readFloatLE(offset + 28), buf.readFloatLE(offset + 32)];
      const v3 = [buf.readFloatLE(offset + 36), buf.readFloatLE(offset + 40), buf.readFloatLE(offset + 44)];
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

  return triangles;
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

function rotatePoint([x, y, z], rxDeg, ryDeg, rzDeg) {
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

function computeNormal(v1, v2, v3) {
  const ux = v2[0] - v1[0], uy = v2[1] - v1[1], uz = v2[2] - v1[2];
  const vx = v3[0] - v1[0], vy = v3[1] - v1[1], vz = v3[2] - v1[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export function writeBinaryStl(triangles, outPath) {
  const buf = Buffer.alloc(84 + triangles.length * 50);
  buf.write('STL Slicer Web - Transformed Binary STL', 0, 'ascii');
  buf.writeUInt32LE(triangles.length, 80);

  let offset = 84;
  for (const [v1, v2, v3] of triangles) {
    const [nx, ny, nz] = computeNormal(v1, v2, v3);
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

/**
 * Transform an STL file and write to outPath.
 * Centers XY around 0 and drops lowest point to Z=0 so OrcaSlicer arranges cleanly flat on bed.
 */
export function transformStl(inPath, outPath, options = {}) {
  const {
    scaleX = 1,
    scaleY = 1,
    scaleZ = 1,
    rotateX = 0,
    rotateY = 0,
    rotateZ = 0,
    mirrorX = false,
  } = options;

  const triangles = parseStl(inPath);
  const origBounds = computeBounds(triangles);
  const cx = (origBounds.minX + origBounds.maxX) / 2;
  const cy = (origBounds.minY + origBounds.maxY) / 2;
  const cz = (origBounds.minZ + origBounds.maxZ) / 2;

  const transformed = triangles.map(([v1, v2, v3]) => {
    const mapVert = ([x, y, z]) => {
      let px = (x - cx) * scaleX * (mirrorX ? -1 : 1);
      let py = (y - cy) * scaleY;
      let pz = (z - cz) * scaleZ;
      return rotatePoint([px, py, pz], rotateX, rotateY, rotateZ);
    };
    const nv1 = mapVert(v1);
    const nv2 = mapVert(v2);
    const nv3 = mapVert(v3);
    // Flip winding if mirrored so normals stay outward
    return mirrorX ? [nv1, nv3, nv2] : [nv1, nv2, nv3];
  });

  // Drop to Z = 0 and re-center XY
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

  writeBinaryStl(transformed, outPath);
  return computeBounds(transformed);
}
