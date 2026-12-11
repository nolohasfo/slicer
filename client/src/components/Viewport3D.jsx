import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

/**
 * Interactive 3D Build Plate Viewport (Three.js) — Mikon Slicer.
 * Supports:
 * - Multi-object placement on the active bed
 * - Live AMS color-band vertex painting preview
 * - Full 3D G-code toolpath preview with layer scrubbing & non-planar Z-path rendering
 * - Click-to-select objects in 3D
 */
export default function Viewport3D({
  objects = [],
  selectedObjectId,
  onSelectObject,
  printer,
  amsEnabled = false,
  amsSlots = [],
  colorBands = [],
  viewMode = 'model', // 'model' | 'gcode'
  gcodePreview = null,
  gcodeMaxLayer = 0,
  showTravel = false,
  onBedStats,
}) {
  const containerRef = useRef(null);
  const sceneRef = useRef(null);
  const cameraRef = useRef(null);
  const bedGroupRef = useRef(null);
  const modelsGroupRef = useRef(null);
  const gcodeGroupRef = useRef(null);
  const geoCacheRef = useRef(new Map()); // modelId -> base BufferGeometry
  const onSelectRef = useRef(onSelectObject);
  onSelectRef.current = onSelectObject;

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      45,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.5,
      6000
    );
    camera.position.set(240, 210, 280);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 35, 0);

    // Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.95);
    scene.add(hemi);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.05);
    dir1.position.set(200, 320, 220);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dir2.position.set(-200, 140, -180);
    scene.add(dir2);

    const bedGroup = new THREE.Group();
    const modelsGroup = new THREE.Group();
    const gcodeGroup = new THREE.Group();
    scene.add(bedGroup);
    scene.add(modelsGroup);
    scene.add(gcodeGroup);
    bedGroupRef.current = bedGroup;
    modelsGroupRef.current = modelsGroup;
    gcodeGroupRef.current = gcodeGroup;

    // Click to select object
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const onPointerDown = (e) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      if (!modelsGroupRef.current?.visible) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(modelsGroupRef.current.children, false);
      if (hits.length > 0 && hits[0].object.userData?.objectId && onSelectRef.current) {
        onSelectRef.current(hits[0].object.userData.objectId);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let animId;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    return () => {
      cancelAnimationFrame(animId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild buildplate when printer changes
  useEffect(() => {
    const bedGroup = bedGroupRef.current;
    if (!bedGroup || !printer) return;

    while (bedGroup.children.length > 0) {
      const child = bedGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }

    const { bedX, bedY, bedZ } = printer;

    const plateGeo = new THREE.PlaneGeometry(bedX, bedY);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x111116,
      roughness: 0.88,
      metalness: 0.12,
      side: THREE.DoubleSide,
    });
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = -0.2;
    bedGroup.add(plate);

    const gridSize = Math.max(bedX, bedY);
    const step = gridSize >= 400 ? 25 : 10;
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / step), 0x2e2e3a, 0x1f1f28);
    grid.scale.set(bedX / gridSize, 1, bedY / gridSize);
    bedGroup.add(grid);

    const boxGeo = new THREE.BoxGeometry(bedX, bedZ, bedY);
    const edges = new THREE.EdgesGeometry(boxGeo);
    const lineMat = new THREE.LineBasicMaterial({ color: 0xd90429, transparent: true, opacity: 0.35 });
    const cage = new THREE.LineSegments(edges, lineMat);
    cage.position.y = bedZ / 2;
    bedGroup.add(cage);
    boxGeo.dispose();

    // Adjust camera distance gently for large beds like CR-10 S5 (500mm)
    if (cameraRef.current) {
      const span = Math.max(bedX, bedY, bedZ);
      const dist = span * 1.15;
      cameraRef.current.position.set(dist * 0.85, dist * 0.72, dist);
    }
  }, [printer]);

  // Render STL models on current bed
  useEffect(() => {
    const modelsGroup = modelsGroupRef.current;
    if (!modelsGroup) return;

    modelsGroup.visible = viewMode === 'model';
    if (viewMode !== 'model') return;

    let cancelled = false;
    const loader = new STLLoader();

    const loadMissing = async () => {
      const promises = objects.map((obj) => {
        if (geoCacheRef.current.has(obj.modelId)) return Promise.resolve();
        return new Promise((resolve) => {
          loader.load(
            obj.previewUrl,
            (geometry) => {
              geometry.computeVertexNormals();
              geometry.center();
              geoCacheRef.current.set(obj.modelId, geometry);
              resolve();
            },
            undefined,
            () => resolve()
          );
        });
      });

      await Promise.all(promises);
      if (cancelled) return;

      // Clear previous meshes
      while (modelsGroup.children.length > 0) {
        const child = modelsGroup.children.pop();
        if (child.geometry) child.geometry.dispose();
        if (child.material) child.material.dispose();
      }

      let anyOutOfBounds = false;
      let totalMinX = Infinity, totalMaxX = -Infinity;
      let totalMinY = Infinity, totalMaxY = -Infinity;
      let totalMaxZ = 0;

      const sortedBands = [...colorBands].sort((a, b) => Number(a.minZ) - Number(b.minZ));
      const slotColorMap = new Map(amsSlots.map((s) => [s.slot, new THREE.Color(s.color)]));

      for (const obj of objects) {
        const baseGeo = geoCacheRef.current.get(obj.modelId);
        if (!baseGeo) continue;

        const geo = baseGeo.clone();
        const t = obj.transform || {};
        const sx = (Number(t.scaleX) || 1) * (t.mirrorX ? -1 : 1);
        const sy = Number(t.scaleY) || 1;
        const sz = Number(t.scaleZ) || 1;
        geo.scale(sx, sy, sz);

        const rx = ((Number(t.rotateX) || 0) * Math.PI) / 180;
        const ry = ((Number(t.rotateY) || 0) * Math.PI) / 180;
        const rz = ((Number(t.rotateZ) || 0) * Math.PI) / 180;
        if (rx) geo.rotateX(rx);
        if (ry) geo.rotateY(ry);
        if (rz) geo.rotateZ(rz);

        // STL Z-up -> Three.js Y-up
        geo.rotateX(-Math.PI / 2);
        geo.computeBoundingBox();

        const box = geo.boundingBox;
        const center = new THREE.Vector3();
        box.getCenter(center);

        const px = Number(obj.posX) || 0;
        const py = Number(obj.posY) || 0;

        // Place at (px, bottom=0, -py)
        geo.translate(-center.x + px, -box.min.y, -center.z - py);
        if (t.mirrorX) geo.computeVertexNormals();
        geo.computeBoundingBox();

        const fb = geo.boundingBox;
        const objOut =
          printer &&
          (fb.min.x < -printer.bedX / 2 - 0.5 ||
            fb.max.x > printer.bedX / 2 + 0.5 ||
            fb.min.z < -printer.bedY / 2 - 0.5 ||
            fb.max.z > printer.bedY / 2 + 0.5 ||
            fb.max.y > printer.bedZ + 0.5);

        if (objOut) anyOutOfBounds = true;
        totalMinX = Math.min(totalMinX, fb.min.x);
        totalMaxX = Math.max(totalMaxX, fb.max.x);
        totalMinY = Math.min(totalMinY, -fb.max.z);
        totalMaxY = Math.max(totalMaxY, -fb.min.z);
        totalMaxZ = Math.max(totalMaxZ, fb.max.y);

        const isSelected = obj.id === selectedObjectId;
        const slotColor = slotColorMap.get(obj.amsSlot ?? 0) || new THREE.Color(0xd8d8e0);

        let mat;
        if (!objOut && amsEnabled && sortedBands.length > 0) {
          // Paint per-vertex colors according to Z-height bands!
          const posAttr = geo.attributes.position;
          const colors = new Float32Array(posAttr.count * 3);
          for (let i = 0; i < posAttr.count; i++) {
            const zHeight = posAttr.getY(i);
            let chosenSlot = obj.amsSlot ?? sortedBands[0].slot;
            for (const b of sortedBands) {
              if (zHeight >= Number(b.minZ)) chosenSlot = b.slot;
            }
            const c = slotColorMap.get(chosenSlot) || slotColor;
            colors[i * 3] = c.r;
            colors[i * 3 + 1] = c.g;
            colors[i * 3 + 2] = c.b;
          }
          geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
          mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.38,
            metalness: 0.14,
            emissive: isSelected ? new THREE.Color(0x2d030b) : new THREE.Color(0x000000),
          });
        } else {
          mat = new THREE.MeshStandardMaterial({
            color: objOut ? 0xd90429 : amsEnabled ? slotColor : 0xd8d8e0,
            roughness: 0.38,
            metalness: 0.16,
            emissive: isSelected ? new THREE.Color(0x2d030b) : new THREE.Color(0x000000),
          });
        }

        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData = { objectId: obj.id };
        modelsGroup.add(mesh);
      }

      if (onBedStats) {
        if (totalMinX === Infinity) {
          onBedStats(null);
        } else {
          onBedStats({
            sizeX: +(totalMaxX - totalMinX).toFixed(1),
            sizeY: +(totalMaxY - totalMinY).toFixed(1),
            sizeZ: +totalMaxZ.toFixed(1),
            outOfBounds: anyOutOfBounds,
            count: objects.length,
          });
        }
      }
    };

    loadMissing();
    return () => {
      cancelled = true;
    };
  }, [objects, selectedObjectId, printer, amsEnabled, amsSlots, colorBands, viewMode, onBedStats]);

  // Render G-code 3D toolpaths when viewMode === 'gcode'
  useEffect(() => {
    const gcodeGroup = gcodeGroupRef.current;
    if (!gcodeGroup) return;

    gcodeGroup.visible = viewMode === 'gcode';
    while (gcodeGroup.children.length > 0) {
      const child = gcodeGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }

    if (viewMode !== 'gcode' || !gcodePreview || !printer) return;

    const halfX = printer.bedX / 2;
    const halfY = printer.bedY / 2;
    const maxIdx = Math.max(0, Math.min(gcodeMaxLayer, gcodePreview.layers.length - 1));

    const slotColors = [
      new THREE.Color(amsSlots[0]?.color || '#D90429'),
      new THREE.Color(amsSlots[1]?.color || '#D4AF37'),
      new THREE.Color(amsSlots[2]?.color || '#F4F4F6'),
      new THREE.Color(amsSlots[3]?.color || '#71717A'),
    ];
    const supportColor = new THREE.Color('#D4AF37');
    const travelColor = new THREE.Color('#3A3A48');

    const positions = [];
    const colors = [];

    for (let li = 0; li <= maxIdx; li++) {
      const layer = gcodePreview.layers[li];
      if (!layer) continue;
      for (const seg of layer.segments) {
        const [x1, y1, z1, x2, y2, z2, type, tool] = seg;
        if (type === 1 && !showTravel) continue;

        // Map printer (X, Y, Z) -> Three.js (X - bedX/2, Z, -(Y - bedY/2))
        positions.push(
          x1 - halfX, z1, -(y1 - halfY),
          x2 - halfX, z2, -(y2 - halfY)
        );

        let col;
        if (type === 2) col = supportColor;
        else if (type === 1) col = travelColor;
        else col = slotColors[tool % 4] || slotColors[0];

        colors.push(col.r, col.g, col.b, col.r, col.g, col.b);
      }
    }

    if (positions.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const mat = new THREE.LineBasicMaterial({ vertexColors: true });
      const lines = new THREE.LineSegments(geo, mat);
      gcodeGroup.add(lines);
    }
  }, [viewMode, gcodePreview, gcodeMaxLayer, showTravel, printer, amsSlots]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      <div className="watermark-overlay">julio gak sengaja ngepromt bikin ini</div>
    </div>
  );
}
