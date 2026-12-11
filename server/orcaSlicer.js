import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import {
  PRINTERS,
  DEFAULT_PRINTER_ID,
  FILAMENTS,
  OPTIMIZATION_PRESETS,
  WATERMARK,
  getStartGcode,
  getEndGcode,
} from './profiles.js';
import { injectAmsColorChanges, applyNonPlanarGcode } from './gcodeHelper.js';

const DEFAULT_ORCA_PATHS = [
  process.env.ORCA_SLICER_PATH,
  'C:\\Users\\Julio Raditya\\.gemini\\antigravity\\scratch\\Tools\\OrcaSlicer\\orca-slicer.exe',
  'C:\\Program Files\\OrcaSlicer\\orca-slicer.exe',
  '/usr/bin/orca-slicer',
].filter(Boolean);

const DEFAULT_PRUSA_PATHS = [
  process.env.PRUSA_SLICER_PATH,
  '/usr/bin/prusa-slicer',
  '/usr/local/bin/prusa-slicer',
  'C:\\Program Files\\Prusa3D\\PrusaSlicer\\prusa-slicer-console.exe',
].filter(Boolean);

export function findOrcaSlicer() {
  for (const p of DEFAULT_ORCA_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function findPrusaSlicer() {
  for (const p of DEFAULT_PRUSA_PATHS) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function detectSlicerEngine() {
  const orca = findOrcaSlicer();
  if (orca) return { engine: 'orca', name: 'OrcaSlicer CLI', path: orca };
  const prusa = findPrusaSlicer();
  if (prusa) return { engine: 'prusa', name: 'PrusaSlicer CLI', path: prusa };
  return null;
}

function buildOrcaConfigs(cfgDir, params) {
  const printer = PRINTERS[params.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
  const filament = FILAMENTS[params.filamentId] || FILAMENTS.PLA;
  const preset = OPTIMIZATION_PRESETS[params.presetId] || OPTIMIZATION_PRESETS.balanced;

  const nozzleDiam = Number(params.nozzleDiameter) || 0.4;
  const layerHeight = Number(params.layerHeight) || preset.layerHeight;
  const firstLayerHeight = Math.max(0.20, Math.min(layerHeight, 0.28));
  const lineWidth = Number(params.lineWidth) || preset.lineWidth;
  const wallLoops = Number(params.wallLoops) || preset.wallLoops;
  const topLayers = Number(params.topShellLayers) || preset.topShellLayers;
  const bottomLayers = Number(params.bottomShellLayers) || preset.bottomShellLayers;
  const infillDensity = Number(params.infillDensity ?? preset.infillDensity);
  const infillPattern = params.infillPattern || preset.infillPattern;
  const combineInfill = Boolean(params.combineInfill ?? preset.combineInfill);
  const enableSupport = Boolean(params.enableSupport);
  const supportType = params.supportType || 'tree(auto)';
  const brimWidth = Number(params.brimWidth ?? (['ABS', 'ASA'].includes(filament.id) ? 5 : 0));

  const speedMult = Number(params.speedMultiplier) || preset.speedMultiplier || 1.0;
  const nozzleBump = Number(params.nozzleBump ?? preset.nozzleBump ?? 0);

  const nozzleTemp = (Number(params.nozzleTemp) || filament.nozzle) + nozzleBump;
  const firstLayerNozzle = Number(params.firstLayerNozzle) || Math.max(filament.firstLayerNozzle, nozzleTemp);
  const bedTemp = Number(params.bedTemp) || filament.bed;
  const firstLayerBed = Number(params.firstLayerBed) || filament.firstLayerBed;

  let outerWallSpeed = Math.round(printer.defaults.outerWallSpeed * speedMult);
  let innerWallSpeed = Math.round(printer.defaults.innerWallSpeed * speedMult);
  let infillSpeed = Math.round(printer.defaults.infillSpeed * speedMult);
  const travelSpeed = Math.round(printer.defaults.travelSpeed * Math.min(speedMult, 1.25));
  const accel = Math.round(printer.defaults.accel * Math.min(speedMult, 1.3));

  // Respect filament speed limits (TPU & Silk PLA)
  if (filament.maxOuterWallSpeed) outerWallSpeed = Math.min(outerWallSpeed, filament.maxOuterWallSpeed);
  if (filament.maxInfillSpeed) {
    innerWallSpeed = Math.min(innerWallSpeed, filament.maxInfillSpeed);
    infillSpeed = Math.min(infillSpeed, filament.maxInfillSpeed);
  }

  const retractionLen = filament.retractionOverride ?? printer.retractionLength;

  const machineJson = {
    type: 'machine',
    name: `${printer.name} Custom`,
    from: 'User',
    instantiation: 'true',
    gcode_flavor: printer.gcodeFlavor,
    printable_area: [
      `0x0`,
      `${printer.bedX}x0`,
      `${printer.bedX}x${printer.bedY}`,
      `0x${printer.bedY}`,
    ],
    printable_height: String(printer.bedZ),
    nozzle_diameter: [String(nozzleDiam)],
    retraction_length: [String(retractionLen)],
    retraction_speed: [String(printer.retractionSpeed)],
    deretraction_speed: [String(printer.retractionSpeed)],
    z_hop: ['0.2'],
    machine_max_acceleration_x: [String(Math.max(accel, 5000))],
    machine_max_acceleration_y: [String(Math.max(accel, 5000))],
    machine_max_acceleration_z: ['500'],
    machine_max_speed_x: [String(Math.max(travelSpeed, 300))],
    machine_max_speed_y: [String(Math.max(travelSpeed, 300))],
    machine_start_gcode: getStartGcode(printer),
    machine_end_gcode: getEndGcode(printer, {
      enableAutoEject: Boolean(params.enableAutoEject),
      ejectCoolTemp: params.ejectCoolTemp,
      ejectSweepZ: params.ejectSweepZ,
      ejectPasses: params.ejectPasses,
    }),
    use_relative_e_distances: '0',
    layer_change_gcode: ';LAYER_CHANGE\n;Z:[layer_z]\n;HEIGHT:[layer_height]',
  };

  const processJson = {
    type: 'process',
    name: 'STL Slicer Web Process',
    from: 'User',
    instantiation: 'true',
    layer_height: String(layerHeight),
    initial_layer_print_height: String(firstLayerHeight),
    line_width: String(lineWidth),
    initial_layer_line_width: String(Math.max(lineWidth, 0.45)),
    outer_wall_line_width: String(lineWidth),
    inner_wall_line_width: String(lineWidth),
    sparse_infill_line_width: String(Math.max(lineWidth, 0.45)),
    wall_loops: String(wallLoops),
    top_shell_layers: String(topLayers),
    bottom_shell_layers: String(bottomLayers),
    sparse_infill_density: `${infillDensity}%`,
    sparse_infill_pattern: infillPattern,
    infill_combination: combineInfill ? '1' : '0',
    initial_layer_speed: String(printer.defaults.layer1Speed),
    initial_layer_infill_speed: String(Math.round(printer.defaults.layer1Speed * 1.2)),
    outer_wall_speed: String(outerWallSpeed),
    inner_wall_speed: String(innerWallSpeed),
    sparse_infill_speed: String(infillSpeed),
    internal_solid_infill_speed: String(innerWallSpeed),
    top_surface_speed: String(outerWallSpeed),
    travel_speed: String(travelSpeed),
    default_acceleration: String(accel),
    outer_wall_acceleration: String(Math.round(accel * 0.7)),
    initial_layer_acceleration: String(Math.min(500, accel)),
    enable_support: enableSupport ? '1' : '0',
    support_type: supportType,
    support_on_build_plate_only: '1',
    support_threshold_angle: '50',
    // Easy-remove support tuning (clean snap-off)
    support_top_z_distance: '0.24',
    support_bottom_z_distance: '0.22',
    support_object_xy_distance: '0.5',
    support_interface_top_layers: '2',
    support_interface_bottom_layers: '1',
    support_interface_spacing: '0.4',
    support_base_pattern_spacing: '3.0',
    brim_type: brimWidth > 0 ? 'outer_only' : 'no_brim',
    brim_width: String(brimWidth),
    skirt_loops: brimWidth > 0 ? '0' : '1',
    skirt_distance: '3',
  };

  const filamentJson = {
    type: 'filament',
    name: `Custom ${filament.name}`,
    from: 'User',
    instantiation: 'true',
    filament_type: [filament.orcaType],
    filament_diameter: ['1.75'],
    filament_density: [String(filament.density)],
    filament_max_volumetric_speed: [String(printer.defaults.maxVolumetricFlow)],
    nozzle_temperature: [String(nozzleTemp)],
    nozzle_temperature_initial_layer: [String(firstLayerNozzle)],
    hot_plate_temp: [String(bedTemp)],
    hot_plate_temp_initial_layer: [String(firstLayerBed)],
    cool_plate_temp: [String(bedTemp)],
    cool_plate_temp_initial_layer: [String(firstLayerBed)],
    textured_plate_temp: [String(bedTemp)],
    textured_plate_temp_initial_layer: [String(firstLayerBed)],
    eng_plate_temp: [String(bedTemp)],
    eng_plate_temp_initial_layer: [String(firstLayerBed)],
    fan_min_speed: [String(filament.fanMin)],
    fan_max_speed: [String(filament.fanMax)],
    close_fan_the_first_x_layers: ['1'],
    slow_down_layer_time: [filament.id.startsWith('PLA') ? '5' : '8'],
  };

  const machinePath = path.join(cfgDir, 'machine.json');
  const processPath = path.join(cfgDir, 'process.json');
  const filamentPath = path.join(cfgDir, 'filament.json');

  fs.writeFileSync(machinePath, JSON.stringify(machineJson, null, 2), 'utf8');
  fs.writeFileSync(processPath, JSON.stringify(processJson, null, 2), 'utf8');
  fs.writeFileSync(filamentPath, JSON.stringify(filamentJson, null, 2), 'utf8');

  return {
    machinePath,
    processPath,
    filamentPath,
    effectiveSettings: {
      printer: printer.name,
      filament: filament.name,
      layerHeight,
      lineWidth,
      wallLoops,
      infillDensity,
      infillPattern,
      nozzleTemp,
      firstLayerNozzle,
      bedTemp,
      firstLayerBed,
      outerWallSpeed,
      infillSpeed,
      accel,
      enableSupport,
      brimWidth,
      enableAutoEject: Boolean(params.enableAutoEject),
      ejectCoolTemp: Number(params.ejectCoolTemp) || 28,
      ejectSweepZ: Number(params.ejectSweepZ) || 3,
      ejectPasses: Number(params.ejectPasses) || 2,
    },
  };
}

function buildPrusaIni(cfgDir, params) {
  const printer = PRINTERS[params.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
  const filament = FILAMENTS[params.filamentId] || FILAMENTS.PLA;
  const preset = OPTIMIZATION_PRESETS[params.presetId] || OPTIMIZATION_PRESETS.balanced;

  const nozzleDiam = Number(params.nozzleDiameter) || 0.4;
  const layerHeight = Number(params.layerHeight) || preset.layerHeight;
  const firstLayerHeight = Math.max(0.20, Math.min(layerHeight, 0.28));
  const lineWidth = Number(params.lineWidth) || preset.lineWidth;
  const wallLoops = Number(params.wallLoops) || preset.wallLoops;
  const topLayers = Number(params.topShellLayers) || preset.topShellLayers;
  const bottomLayers = Number(params.bottomShellLayers) || preset.bottomShellLayers;
  const infillDensity = Number(params.infillDensity ?? preset.infillDensity);
  const patternMap = {
    lightning: 'lightning',
    gyroid: 'gyroid',
    cubic: 'adaptivecubic',
    grid: 'grid',
    'zig-zag': 'rectilinear',
  };
  const infillPattern = patternMap[params.infillPattern || preset.infillPattern] || 'gyroid';
  const combineInfill = Boolean(params.combineInfill ?? preset.combineInfill);
  const enableSupport = Boolean(params.enableSupport);
  const brimWidth = Number(params.brimWidth ?? (['ABS', 'ASA'].includes(filament.id) ? 5 : 0));

  const speedMult = Number(params.speedMultiplier) || preset.speedMultiplier || 1.0;
  const nozzleBump = Number(params.nozzleBump ?? preset.nozzleBump ?? 0);
  const nozzleTemp = (Number(params.nozzleTemp) || filament.nozzle) + nozzleBump;
  const firstLayerNozzle = Number(params.firstLayerNozzle) || Math.max(filament.firstLayerNozzle, nozzleTemp);
  const bedTemp = Number(params.bedTemp) || filament.bed;
  const firstLayerBed = Number(params.firstLayerBed) || filament.firstLayerBed;

  let outerWallSpeed = Math.round(printer.defaults.outerWallSpeed * speedMult);
  let innerWallSpeed = Math.round(printer.defaults.innerWallSpeed * speedMult);
  let infillSpeed = Math.round(printer.defaults.infillSpeed * speedMult);
  const travelSpeed = Math.round(printer.defaults.travelSpeed * Math.min(speedMult, 1.25));
  const accel = Math.round(printer.defaults.accel * Math.min(speedMult, 1.3));

  if (filament.maxOuterWallSpeed) outerWallSpeed = Math.min(outerWallSpeed, filament.maxOuterWallSpeed);
  if (filament.maxInfillSpeed) {
    innerWallSpeed = Math.min(innerWallSpeed, filament.maxInfillSpeed);
    infillSpeed = Math.min(infillSpeed, filament.maxInfillSpeed);
  }
  const retractionLen = filament.retractionOverride ?? printer.retractionLength;

  const startGcode = getStartGcode(printer)
    .replace(/\[bed_temperature_initial_layer_single\]/g, String(firstLayerBed))
    .replace(/\[nozzle_temperature_initial_layer\]/g, String(firstLayerNozzle))
    .replace(/\n/g, '\\n');
  const endGcode = getEndGcode(printer, {
    enableAutoEject: Boolean(params.enableAutoEject),
    ejectCoolTemp: params.ejectCoolTemp,
    ejectSweepZ: params.ejectSweepZ,
    ejectPasses: params.ejectPasses,
  }).replace(/\n/g, '\\n');

  const ini = [
    `gcode_flavor = ${printer.gcodeFlavor === 'klipper' ? 'klipper' : 'marlin2'}`,
    `bed_shape = 0x0,${printer.bedX}x0,${printer.bedX}x${printer.bedY},0x${printer.bedY}`,
    `max_print_height = ${printer.bedZ}`,
    `nozzle_diameter = ${nozzleDiam}`,
    `filament_diameter = 1.75`,
    `filament_density = ${filament.density}`,
    `filament_max_volumetric_speed = ${printer.defaults.maxVolumetricFlow}`,
    `retract_length = ${retractionLen}`,
    `retract_speed = ${printer.retractionSpeed}`,
    `layer_height = ${layerHeight}`,
    `first_layer_height = ${firstLayerHeight}`,
    `extrusion_width = ${lineWidth}`,
    `perimeters = ${wallLoops}`,
    `top_solid_layers = ${topLayers}`,
    `bottom_solid_layers = ${bottomLayers}`,
    `fill_density = ${infillDensity}%`,
    `fill_pattern = ${infillPattern}`,
    `infill_every_layers = ${combineInfill ? 2 : 1}`,
    `first_layer_speed = ${printer.defaults.layer1Speed}`,
    `external_perimeter_speed = ${outerWallSpeed}`,
    `perimeter_speed = ${innerWallSpeed}`,
    `infill_speed = ${infillSpeed}`,
    `travel_speed = ${travelSpeed}`,
    `default_acceleration = ${accel}`,
    `temperature = ${nozzleTemp}`,
    `first_layer_temperature = ${firstLayerNozzle}`,
    `bed_temperature = ${bedTemp}`,
    `first_layer_bed_temperature = ${firstLayerBed}`,
    `min_fan_speed = ${filament.fanMin}`,
    `max_fan_speed = ${filament.fanMax}`,
    `disable_fan_first_layers = 1`,
    `support_material = ${enableSupport ? 1 : 0}`,
    `support_material_style = organic`,
    `support_material_buildplate_only = 1`,
    `support_material_threshold = 50`,
    `support_material_contact_distance = 0.24`,
    `support_material_xy_spacing = 0.5`,
    `support_material_interface_layers = 2`,
    `support_material_interface_spacing = 0.4`,
    `brim_width = ${brimWidth}`,
    `skirts = ${brimWidth > 0 ? 0 : 1}`,
    `use_relative_e_distances = 0`,
    `start_gcode = ${startGcode}`,
    `end_gcode = ${endGcode}`,
    `before_layer_gcode = ;LAYER_CHANGE\\n;Z:[layer_z]`,
  ].join('\n');

  const iniPath = path.join(cfgDir, 'prusa_config.ini');
  fs.writeFileSync(iniPath, ini, 'utf8');
  return {
    iniPath,
    effectiveSettings: {
      printer: printer.name,
      filament: filament.name,
      layerHeight,
      lineWidth,
      wallLoops,
      infillDensity,
      infillPattern,
      nozzleTemp,
      firstLayerNozzle,
      bedTemp,
      firstLayerBed,
      outerWallSpeed,
      infillSpeed,
      accel,
      enableSupport,
      brimWidth,
      enableAutoEject: Boolean(params.enableAutoEject),
      ejectCoolTemp: Number(params.ejectCoolTemp) || 28,
      ejectSweepZ: Number(params.ejectSweepZ) || 3,
      ejectPasses: Number(params.ejectPasses) || 2,
    },
  };
}

function applyPostProcessors(gcodePath, params, printer) {
  // Always prepend watermark comment
  const raw = fs.readFileSync(gcodePath, 'utf8');
  if (!raw.includes(WATERMARK)) {
    fs.writeFileSync(gcodePath, `; Generated by ${WATERMARK} Web Slicer (${printer.name})\n${raw}`, 'utf8');
  }

  let amsResult = null;
  if (params.amsEnabled && Array.isArray(params.colorBands) && params.colorBands.length > 0) {
    amsResult = injectAmsColorChanges(gcodePath, {
      bands: params.colorBands,
      supportsAms: Boolean(printer.supportsAms),
      slots: params.amsSlots || [],
    });
  }

  let nonPlanarResult = null;
  if (params.enableNonPlanar) {
    nonPlanarResult = applyNonPlanarGcode(gcodePath, {
      amplitude: params.nonPlanarAmplitude ?? 0.4,
      maxAngleDeg: params.nonPlanarMaxAngle ?? 12,
      startPct: params.nonPlanarStartPct ?? 70,
    });
  }

  return { amsResult, nonPlanarResult };
}

export async function runOrcaSlice({ stlPath, outputDir, params }) {
  const detected = detectSlicerEngine();
  if (!detected) {
    throw new Error(
      'Slicer CLI tidak ditemukan. Install OrcaSlicer atau PrusaSlicer CLI, atau set ORCA_SLICER_PATH / PRUSA_SLICER_PATH.'
    );
  }

  const printer = PRINTERS[params.printerId] || PRINTERS[DEFAULT_PRINTER_ID];
  fs.mkdirSync(outputDir, { recursive: true });
  const cfgDir = path.join(outputDir, 'cfg');
  fs.mkdirSync(cfgDir, { recursive: true });

  if (detected.engine === 'prusa') {
    const { iniPath, effectiveSettings } = buildPrusaIni(cfgDir, params);
    const outGcode = path.join(outputDir, 'output.gcode');
    const args = [
      '--export-gcode',
      '--center',
      `${Math.round(printer.bedX / 2)},${Math.round(printer.bedY / 2)}`,
      '--load',
      iniPath,
      '-o',
      outGcode,
      stlPath,
    ];

    const logs = await new Promise((resolve, reject) => {
      const child = spawn(detected.path, args, { windowsHide: true });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (d) => { stdout += d.toString(); });
      child.stderr.on('data', (d) => { stderr += d.toString(); });
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
    });

    if (!fs.existsSync(outGcode)) {
      throw new Error(`PrusaSlicer gagal menghasilkan G-code (exit ${logs.code}).\n${logs.stderr || logs.stdout}`.trim());
    }
    const post = applyPostProcessors(outGcode, params, printer);
    return {
      gcodePath: outGcode,
      gcodeFilename: 'output.gcode',
      effectiveSettings: { ...effectiveSettings, ...post },
      logs: (logs.stdout + '\n' + logs.stderr).trim().slice(-2000),
    };
  }

  const { machinePath, processPath, filamentPath, effectiveSettings } = buildOrcaConfigs(cfgDir, params);

  const args = [
    '--arrange', '1',
    '--load-settings', `${machinePath};${processPath}`,
    '--load-filaments', filamentPath,
    '--slice', '0',
    '--outputdir', outputDir,
    stlPath,
  ];

  const logs = await new Promise((resolve, reject) => {
    const child = spawn(detected.path, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });

  // Find generated .gcode file in outputDir
  const files = fs.readdirSync(outputDir).filter((f) => f.toLowerCase().endsWith('.gcode'));
  if (!files.length) {
    throw new Error(
      `OrcaSlicer gagal menghasilkan G-code (exit ${logs.code}).\n${logs.stderr || logs.stdout}`.trim()
    );
  }

  const gcodePath = path.join(outputDir, files[0]);
  const post = applyPostProcessors(gcodePath, params, printer);
  return {
    gcodePath,
    gcodeFilename: files[0],
    effectiveSettings: { ...effectiveSettings, ...post },
    logs: (logs.stdout + '\n' + logs.stderr).trim().slice(-2000),
  };
}
