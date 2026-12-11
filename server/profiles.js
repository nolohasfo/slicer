// Printer Profiles (Strictly 4 Printers), Filament Presets, AMS Defaults & /slice Optimization Presets
// Mikon Slicer — julio gak sengaja ngepromt bikin ini

export const WATERMARK = 'Mikon Slicer (julio gak sengaja ngepromt bikin ini)';

export const DEFAULT_PRINTER_ID = 'creality_ender3_v2';

export const PRINTERS = {
  creality_ender3_v2: {
    id: 'creality_ender3_v2',
    name: 'Creality Ender-3 V2',
    brand: 'Creality',
    bedX: 220,
    bedY: 220,
    bedZ: 250,
    extruder: 'Bowden',
    firmware: 'Marlin',
    gcodeFlavor: 'marlin2',
    supportsAms: false,
    retractionLength: 5.5,
    retractionSpeed: 45,
    speedClass: 'marlin_std',
    defaults: {
      layer1Speed: 22,
      outerWallSpeed: 50,
      innerWallSpeed: 75,
      infillSpeed: 85,
      travelSpeed: 160,
      accel: 800,
      maxVolumetricFlow: 11,
    },
  },
  creality_cr10_s5: {
    id: 'creality_cr10_s5',
    name: 'Creality CR-10 S5',
    brand: 'Creality',
    bedX: 500,
    bedY: 500,
    bedZ: 500,
    extruder: 'Bowden (Large Format)',
    firmware: 'Marlin',
    gcodeFlavor: 'marlin2',
    supportsAms: false,
    retractionLength: 6.0,
    retractionSpeed: 45,
    speedClass: 'marlin_std',
    defaults: {
      layer1Speed: 20,
      outerWallSpeed: 45,
      innerWallSpeed: 65,
      infillSpeed: 80,
      travelSpeed: 150,
      accel: 600,
      maxVolumetricFlow: 11,
    },
  },
  bambu_a1: {
    id: 'bambu_a1',
    name: 'Bambu Lab A1',
    brand: 'Bambu Lab',
    bedX: 256,
    bedY: 256,
    bedZ: 256,
    extruder: 'Direct Drive (High Speed)',
    firmware: 'Bambu / Klipper',
    gcodeFlavor: 'marlin2',
    supportsAms: true,
    amsSlots: 4,
    retractionLength: 0.8,
    retractionSpeed: 30,
    speedClass: 'klipper_fast',
    defaults: {
      layer1Speed: 50,
      outerWallSpeed: 180,
      innerWallSpeed: 260,
      infillSpeed: 270,
      travelSpeed: 500,
      accel: 8000,
      maxVolumetricFlow: 22,
    },
  },
  bambu_a1_mini: {
    id: 'bambu_a1_mini',
    name: 'Bambu Lab A1 Mini',
    brand: 'Bambu Lab',
    bedX: 180,
    bedY: 180,
    bedZ: 180,
    extruder: 'Direct Drive (High Speed)',
    firmware: 'Bambu / Klipper',
    gcodeFlavor: 'marlin2',
    supportsAms: true,
    amsSlots: 4,
    retractionLength: 0.8,
    retractionSpeed: 30,
    speedClass: 'klipper_fast',
    defaults: {
      layer1Speed: 50,
      outerWallSpeed: 180,
      innerWallSpeed: 250,
      infillSpeed: 260,
      travelSpeed: 480,
      accel: 8000,
      maxVolumetricFlow: 22,
    },
  },
};

// Backwards-compatible alias
export const CREALITY_PRINTERS = PRINTERS;

export const DEFAULT_AMS_SLOTS = [
  { slot: 0, name: 'Slot 1 (Crimson)', color: '#D90429', filamentId: 'PLA' },
  { slot: 1, name: 'Slot 2 (Royal Gold)', color: '#D4AF37', filamentId: 'PLA' },
  { slot: 2, name: 'Slot 3 (Alabaster)', color: '#F4F4F6', filamentId: 'PLA' },
  { slot: 3, name: 'Slot 4 (Steel)', color: '#71717A', filamentId: 'PLA' },
];

export const FILAMENTS = {
  PLA: {
    id: 'PLA',
    name: 'PLA',
    orcaType: 'PLA',
    firstLayerNozzle: 210,
    nozzle: 205,
    firstLayerBed: 60,
    bed: 60,
    fanMin: 100,
    fanMax: 100,
    density: 1.24,
    costPerKgIdr: 180000,
    notes: 'Serbaguna, mudah menempel di bed, fan 100% setelah layer 1.',
  },
  'PLA+': {
    id: 'PLA+',
    name: 'PLA+ / Tough PLA',
    orcaType: 'PLA',
    firstLayerNozzle: 215,
    nozzle: 210,
    firstLayerBed: 65,
    bed: 60,
    fanMin: 100,
    fanMax: 100,
    density: 1.24,
    costPerKgIdr: 210000,
    notes: 'Lebih kuat dari PLA biasa, butuh suhu sedikit lebih tinggi.',
  },
  SILK: {
    id: 'SILK',
    name: 'Silk PLA',
    orcaType: 'PLA',
    firstLayerNozzle: 215,
    nozzle: 210,
    firstLayerBed: 60,
    bed: 60,
    fanMin: 100,
    fanMax: 100,
    density: 1.24,
    costPerKgIdr: 230000,
    maxOuterWallSpeed: 55,
    notes: 'Outer wall dijaga 40–60 mm/s agar hasil tetap mengkilap.',
  },
  PETG: {
    id: 'PETG',
    name: 'PETG',
    orcaType: 'PETG',
    firstLayerNozzle: 240,
    nozzle: 235,
    firstLayerBed: 80,
    bed: 75,
    fanMin: 20,
    fanMax: 40,
    density: 1.27,
    costPerKgIdr: 220000,
    notes: 'Gunakan glue stick di glass/PEI; hindari fan 100%.',
  },
  ABS: {
    id: 'ABS',
    name: 'ABS',
    orcaType: 'ABS',
    firstLayerNozzle: 250,
    nozzle: 245,
    firstLayerBed: 100,
    bed: 100,
    fanMin: 0,
    fanMax: 15,
    density: 1.04,
    costPerKgIdr: 210000,
    notes: 'Butuh enclosure; aktifkan brim untuk cegah warping.',
  },
  ASA: {
    id: 'ASA',
    name: 'ASA',
    orcaType: 'ASA',
    firstLayerNozzle: 255,
    nozzle: 250,
    firstLayerBed: 105,
    bed: 100,
    fanMin: 0,
    fanMax: 20,
    density: 1.07,
    costPerKgIdr: 260000,
    notes: 'Tahan UV untuk outdoor; disarankan pakai enclosure.',
  },
  TPU: {
    id: 'TPU',
    name: 'TPU 95A',
    orcaType: 'TPU',
    firstLayerNozzle: 225,
    nozzle: 220,
    firstLayerBed: 50,
    bed: 45,
    fanMin: 50,
    fanMax: 80,
    density: 1.21,
    costPerKgIdr: 280000,
    maxOuterWallSpeed: 35,
    maxInfillSpeed: 40,
    retractionOverride: 0.6,
    notes: 'Cocok Direct Drive; cetak lambat (25–40 mm/s), retract rendah.',
  },
  NYLON: {
    id: 'NYLON',
    name: 'PA / Nylon',
    orcaType: 'PA',
    firstLayerNozzle: 265,
    nozzle: 260,
    firstLayerBed: 85,
    bed: 80,
    fanMin: 0,
    fanMax: 0,
    density: 1.14,
    costPerKgIdr: 450000,
    notes: 'Keringkan filamen dulu; butuh all-metal hotend.',
  },
};

export const OPTIMIZATION_PRESETS = {
  ultra_hemat: {
    id: 'ultra_hemat',
    name: 'Ultra Hemat (Display / Figure)',
    description: 'Hemat filamen 35–60% pakai Lightning infill & 2 walls.',
    layerHeight: 0.20,
    lineWidth: 0.42,
    wallLoops: 2,
    topShellLayers: 3,
    bottomShellLayers: 3,
    infillDensity: 12,
    infillPattern: 'lightning',
    combineInfill: false,
    speedMultiplier: 1.0,
    nozzleBump: 0,
  },
  balanced: {
    id: 'balanced',
    name: 'Hemat & Kuat (Casing / Daily)',
    description: 'Seimbang untuk enclosure & penggunaan harian (Gyroid 15%).',
    layerHeight: 0.20,
    lineWidth: 0.42,
    wallLoops: 3,
    topShellLayers: 4,
    bottomShellLayers: 3,
    infillDensity: 15,
    infillPattern: 'gyroid',
    combineInfill: false,
    speedMultiplier: 1.0,
    nozzleBump: 0,
  },
  structural: {
    id: 'structural',
    name: 'Kuat Mekanikal (Bracket / Part)',
    description: '4 walls + 22% Gyroid — lebih kuat & hemat dibanding 50% infill.',
    layerHeight: 0.20,
    lineWidth: 0.44,
    wallLoops: 4,
    topShellLayers: 5,
    bottomShellLayers: 4,
    infillDensity: 22,
    infillPattern: 'gyroid',
    combineInfill: false,
    speedMultiplier: 0.95,
    nozzleBump: 0,
  },
  speed_draft: {
    id: 'speed_draft',
    name: 'Speed-Up Cepat (-25% s/d -40% Waktu)',
    description: 'Layer 0.28 mm, line width 0.48 mm, 2 walls, infill cepat + temp bump +5°C.',
    layerHeight: 0.28,
    lineWidth: 0.48,
    wallLoops: 2,
    topShellLayers: 3,
    bottomShellLayers: 3,
    infillDensity: 12,
    infillPattern: 'grid',
    combineInfill: true,
    speedMultiplier: 1.2,
    nozzleBump: 5,
  },
};

export function getStartGcode(printer) {
  const primeY = Math.min(160, printer.bedY - 20);
  if (printer.brand === 'Bambu Lab') {
    return [
      `; === ${WATERMARK} — ${printer.name} Start G-code ===`,
      'G90 ; Absolute positioning',
      'M82 ; Absolute extrusion',
      'M140 S[bed_temperature_initial_layer_single] ; Start heating bed',
      'M104 S[nozzle_temperature_initial_layer] ; Start heating nozzle',
      'G28 ; Home all axes',
      'M190 S[bed_temperature_initial_layer_single] ; Wait for bed temp',
      'M109 S[nozzle_temperature_initial_layer] ; Wait for nozzle temp',
      'G92 E0',
      'G1 Z2.0 F3000',
      'G1 X8.0 Y15 Z0.24 F9000.0',
      `G1 X8.0 Y${primeY} Z0.24 F1800.0 E14 ; Prime line 1`,
      `G1 X8.4 Y${primeY} Z0.24 F9000.0`,
      'G1 X8.4 Y15 Z0.24 F1800.0 E28 ; Prime line 2',
      'G92 E0',
      'G1 Z2.0 F3000',
    ].join('\n');
  }

  return [
    `; === ${WATERMARK} — ${printer.name} Start G-code ===`,
    'G90 ; Absolute positioning',
    'M82 ; Absolute extrusion',
    'M140 S[bed_temperature_initial_layer_single] ; Start heating bed',
    'M104 S[nozzle_temperature_initial_layer] ; Start heating nozzle',
    'G28 ; Home all axes',
    'M190 S[bed_temperature_initial_layer_single] ; Wait for bed temp',
    'M109 S[nozzle_temperature_initial_layer] ; Wait for nozzle temp',
    'G92 E0',
    'G1 Z2.0 F3000',
    'G1 X5.0 Y20 Z0.28 F5000.0',
    `G1 X5.0 Y${primeY} Z0.28 F1500.0 E15 ; Prime line 1`,
    `G1 X5.4 Y${primeY} Z0.28 F5000.0`,
    'G1 X5.4 Y20 Z0.28 F1500.0 E30 ; Prime line 2',
    'G92 E0',
    'G1 Z2.0 F3000',
  ].join('\n');
}

export function getEndGcode(printer, options = {}) {
  const presentY = Math.max(150, printer.bedY - 15);

  if (options.enableAutoEject) {
    const waitMin = Math.max(1, Math.min(60, Math.round(Number(options.ejectWaitMin) || 15)));
    const sweepZ = Math.max(1.5, Math.min(20, Number(options.ejectSweepZ) || 3));
    const passes = Math.max(1, Math.min(3, Number(options.ejectPasses) || 2));
    const centerX = Math.round(printer.bedX / 2);
    const backY = Math.max(120, printer.bedY - 10);
    const frontY = 5;

    const lines = [
      `; === ${WATERMARK} — ${printer.name} AUTO-EJECT End G-code ===`,
      `; Tunggu pendinginan ${waitMin} menit setelah print selesai, lalu nozzle mendorong hasil print`,
      'G91 ; Relative positioning',
      'G1 E-2 F2700 ; Retract filament',
      'G1 Z15 F2400 ; Lift nozzle clear of print',
      'G90 ; Absolute positioning',
      'M104 S0 ; Hotend off immediately',
      'M140 S0 ; Bed heater off immediately',
      'M106 S255 ; Full fan to cool print faster',
      `G1 X${centerX} Y${backY} F3600 ; Park behind print during ${waitMin}-minute cooldown`,
      `; --- Cooldown Timer: ${waitMin} menit (${waitMin * 60} detik) ---`,
    ];

    for (let m = 1; m <= waitMin; m++) {
      lines.push(`G4 P60000 ; Cooldown wait ${m}/${waitMin} min`);
    }

    lines.push('M106 S0 ; Fan off before pushing');

    for (let i = 0; i < passes; i++) {
      const xOffset = i === 0 ? 0 : i === 1 ? -25 : 25;
      const pushX = Math.max(15, Math.min(printer.bedX - 15, centerX + xOffset));
      lines.push(
        `; --- Auto-Eject Pass ${i + 1}/${passes} ---`,
        `G1 X${pushX} Y${backY} F3600 ; Align behind print`,
        `G1 Z${sweepZ.toFixed(1)} F1200 ; Lower to safe sweep height (${sweepZ.toFixed(1)}mm)`,
        `G1 Y${frontY} F1800 ; Push finished print off the bed!`,
        'G1 Z20 F2400 ; Lift clear'
      );
    }

    lines.push(
      `G1 X5 Y${backY} F3000 ; Park safely`,
      'M106 S0 ; Fan off',
      'M104 S0 ; Hotend off',
      'M140 S0 ; Bed off',
      'M84 ; Disable steppers'
    );
    return lines.join('\n');
  }

  return [
    `; === ${WATERMARK} — ${printer.name} Safe End G-code ===`,
    'G91 ; Relative positioning',
    'G1 E-2 F2700 ; Retract',
    'G1 Z5 F2400 ; Lift nozzle',
    'G90 ; Absolute positioning',
    `G1 X5 Y${presentY} F3000 ; Present print`,
    'M106 S0 ; Fan off',
    'M104 S0 ; Hotend off',
    'M140 S0 ; Bed off',
    'M84 ; Disable steppers',
  ].join('\n');
}
