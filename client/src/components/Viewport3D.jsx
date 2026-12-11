import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

/**
 * Interactive 3D Build Plate Viewport (Three.js).
 * Displays Creality bed grid + build volume wireframe + uploaded STL with live scale/rotate/mirror preview.
 * Note: STL uses Z-up; Three.js scene uses Y-up. We map STL (x, y, z) -> Three (x, z, -y) via group rotation.
 */
export default function Viewport3D({ previewUrl, printer, transform, onComputedSize }) {
  const containerRef = useRef(null);
  const sceneRef = useRef(null);
  const meshRef = useRef(null);
  const baseGeometryRef = useRef(null);
  const bedGroupRef = useRef(null);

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
      3000
    );
    camera.position.set(220, 190, 260);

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
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.9);
    scene.add(hemi);
    const dir1 = new THREE.DirectionalLight(0xffffff, 1.1);
    dir1.position.set(160, 280, 180);
    scene.add(dir1);
    const dir2 = new THREE.DirectionalLight(0x93c5fd, 0.45);
    dir2.position.set(-180, 120, -160);
    scene.add(dir2);

    const bedGroup = new THREE.Group();
    scene.add(bedGroup);
    bedGroupRef.current = bedGroup;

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
      ro.disconnect();
      controls.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild Creality buildplate when printer changes
  useEffect(() => {
    const bedGroup = bedGroupRef.current;
    if (!bedGroup || !printer) return;

    while (bedGroup.children.length > 0) {
      const child = bedGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
    }

    const { bedX, bedY, bedZ } = printer;

    // Plate base
    const plateGeo = new THREE.PlaneGeometry(bedX, bedY);
    const plateMat = new THREE.MeshStandardMaterial({
      color: 0x181e29,
      roughness: 0.85,
      metalness: 0.1,
      side: THREE.DoubleSide,
    });
    const plate = new THREE.Mesh(plateGeo, plateMat);
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = -0.2;
    bedGroup.add(plate);

    // 10mm grid
    const gridSize = Math.max(bedX, bedY);
    const grid = new THREE.GridHelper(gridSize, Math.round(gridSize / 10), 0x334155, 0x1f2735);
    grid.scale.set(bedX / gridSize, 1, bedY / gridSize);
    bedGroup.add(grid);

    // Build volume wireframe
    const boxGeo = new THREE.BoxGeometry(bedX, bedZ, bedY);
    const edges = new THREE.EdgesGeometry(boxGeo);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.45 });
    const cage = new THREE.LineSegments(edges, lineMat);
    cage.position.y = bedZ / 2;
    bedGroup.add(cage);
    boxGeo.dispose();
  }, [printer]);

  // Load STL whenever previewUrl changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    if (meshRef.current) {
      scene.remove(meshRef.current);
      meshRef.current.geometry.dispose();
      meshRef.current.material.dispose();
      meshRef.current = null;
    }
    if (baseGeometryRef.current) {
      baseGeometryRef.current.dispose();
      baseGeometryRef.current = null;
    }

    if (!previewUrl) return;

    const loader = new STLLoader();
    loader.load(previewUrl, (geometry) => {
      geometry.computeVertexNormals();
      geometry.center();
      baseGeometryRef.current = geometry;

      const mat = new THREE.MeshStandardMaterial({
        color: 0x10b981,
        roughness: 0.42,
        metalness: 0.12,
      });

      const mesh = new THREE.Mesh(geometry.clone(), mat);
      scene.add(mesh);
      meshRef.current = mesh;
      applyTransformToMesh();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewUrl]);

  function applyTransformToMesh() {
    const mesh = meshRef.current;
    const baseGeo = baseGeometryRef.current;
    if (!mesh || !baseGeo) return;

    const geo = baseGeo.clone();
    const sx = (Number(transform.scaleX) || 1) * (transform.mirrorX ? -1 : 1);
    const sy = Number(transform.scaleY) || 1;
    const sz = Number(transform.scaleZ) || 1;

    geo.scale(sx, sy, sz);

    const rx = ((Number(transform.rotateX) || 0) * Math.PI) / 180;
    const ry = ((Number(transform.rotateY) || 0) * Math.PI) / 180;
    const rz = ((Number(transform.rotateZ) || 0) * Math.PI) / 180;

    // Match backend stlTransform.js order: X -> Y -> Z in STL Z-up space
    if (rx) geo.rotateX(rx);
    if (ry) geo.rotateY(ry);
    if (rz) geo.rotateZ(rz);

    // Convert STL Z-up -> Three.js Y-up
    geo.rotateX(-Math.PI / 2);
    geo.computeBoundingBox();

    const box = geo.boundingBox;
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    // Center X/Z on bed and drop bottom to Y = 0
    geo.translate(-center.x, -box.min.y, -center.z);
    if (transform.mirrorX) {
      geo.computeVertexNormals();
    }

    mesh.geometry.dispose();
    mesh.geometry = geo;

    const sizeX = +size.x.toFixed(1);
    const sizeY = +size.z.toFixed(1); // Three Z is printer Y
    const sizeZ = +size.y.toFixed(1); // Three Y is printer Z

    const outOfBounds =
      printer && (sizeX > printer.bedX || sizeY > printer.bedY || sizeZ > printer.bedZ);
    mesh.material.color.setHex(outOfBounds ? 0xef4444 : 0x10b981);

    if (onComputedSize) {
      onComputedSize({ sizeX, sizeY, sizeZ, outOfBounds: Boolean(outOfBounds) });
    }
  }

  useEffect(() => {
    applyTransformToMesh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transform, printer]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
