import React from 'react';
import { Printer, Flame, Sliders, Layers } from 'lucide-react';

export default function SlicePanel({
  config,
  settings,
  onChange,
  onSelectFilament,
  onSelectPreset,
}) {
  const selectedPrinter = config.printers.find((p) => p.id === settings.printerId) || config.printers[0];
  const selectedFilament = config.filaments.find((f) => f.id === settings.filamentId) || config.filaments[0];

  const set = (key, val) => onChange({ ...settings, [key]: val });

  return (
    <>
      {/* 1. Printer Creality */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Printer size={14} /> Printer Creality
          </span>
          {selectedPrinter && (
            <span className="mono" style={{ fontSize: 11, color: '#10b981' }}>
              {selectedPrinter.bedX}×{selectedPrinter.bedY}×{selectedPrinter.bedZ} mm
            </span>
          )}
        </div>
        <div className="field">
          <select
            value={settings.printerId}
            onChange={(e) => set('printerId', e.target.value)}
          >
            {config.printers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.firmware})
              </option>
            ))}
          </select>
        </div>
        {selectedPrinter && (
          <div className="note-text">
            {selectedPrinter.extruder} · Retract {selectedPrinter.retractionLength} mm · Max Flow{' '}
            {selectedPrinter.defaults.maxVolumetricFlow} mm³/s
          </div>
        )}
      </div>

      {/* 2. Filament & Suhu */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Flame size={14} /> Filamen & Suhu
          </span>
          {selectedFilament && (
            <span className="mono" style={{ fontSize: 11 }}>
              {selectedFilament.density} g/cm³
            </span>
          )}
        </div>
        <div className="field">
          <select
            value={settings.filamentId}
            onChange={(e) => onSelectFilament(e.target.value)}
          >
            {config.filaments.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.nozzle}°C / Bed {f.bed}°C)
              </option>
            ))}
          </select>
        </div>
        <div className="field-grid">
          <div className="field">
            <label>Nozzle Layer 1 (°C)</label>
            <input
              type="number"
              min="170"
              max="300"
              value={settings.firstLayerNozzle}
              onChange={(e) => set('firstLayerNozzle', Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Nozzle Print (°C)</label>
            <input
              type="number"
              min="170"
              max="300"
              value={settings.nozzleTemp}
              onChange={(e) => set('nozzleTemp', Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Bed Layer 1 (°C)</label>
            <input
              type="number"
              min="0"
              max="120"
              value={settings.firstLayerBed}
              onChange={(e) => set('firstLayerBed', Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Bed Print (°C)</label>
            <input
              type="number"
              min="0"
              max="120"
              value={settings.bedTemp}
              onChange={(e) => set('bedTemp', Number(e.target.value))}
            />
          </div>
        </div>
        {selectedFilament && <div className="note-text">{selectedFilament.notes}</div>}
      </div>

      {/* 3. Preset Optimasi /slice */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={14} /> Optimasi Gramasi & Kecepatan
          </span>
        </div>
        <div className="preset-grid">
          {config.presets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`preset-btn ${settings.presetId === preset.id ? 'active' : ''}`}
              onClick={() => onSelectPreset(preset.id)}
            >
              <span className="preset-name">{preset.name.split('(')[0].trim()}</span>
              <span className="preset-desc">{preset.description}</span>
            </button>
          ))}
        </div>
      </div>

      {/* 4. Detail Parameter Slicing */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={14} /> Parameter Slicing
          </span>
        </div>
        <div className="field-grid-3">
          <div className="field">
            <label>Layer (mm)</label>
            <select
              value={settings.layerHeight}
              onChange={(e) => set('layerHeight', Number(e.target.value))}
            >
              <option value={0.12}>0.12 (Detail)</option>
              <option value={0.16}>0.16 (Halus)</option>
              <option value={0.2}>0.20 (Standar)</option>
              <option value={0.24}>0.24 (Cepat)</option>
              <option value={0.28}>0.28 (Draft)</option>
            </select>
          </div>
          <div className="field">
            <label>Walls</label>
            <input
              type="number"
              min="1"
              max="8"
              value={settings.wallLoops}
              onChange={(e) => set('wallLoops', Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>Infill (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              value={settings.infillDensity}
              onChange={(e) => set('infillDensity', Number(e.target.value))}
            />
          </div>
        </div>

        <div className="field-grid">
          <div className="field">
            <label>Pola Infill</label>
            <select
              value={settings.infillPattern}
              onChange={(e) => set('infillPattern', e.target.value)}
            >
              <option value="lightning">Lightning (Super Hemat)</option>
              <option value="gyroid">Gyroid (Seimbang & Kuat)</option>
              <option value="cubic">Adaptive Cubic</option>
              <option value="grid">Grid (Cepat)</option>
              <option value="zig-zag">Rectilinear / Zig-Zag</option>
            </select>
          </div>
          <div className="field">
            <label>Brim (mm)</label>
            <input
              type="number"
              min="0"
              max="20"
              value={settings.brimWidth}
              onChange={(e) => set('brimWidth', Number(e.target.value))}
            />
          </div>
        </div>

        <label className="toggle-row">
          <span>Aktifkan Support (Tree / Organic, Buildplate Only)</span>
          <input
            type="checkbox"
            checked={settings.enableSupport}
            onChange={(e) => set('enableSupport', e.target.checked)}
          />
        </label>

        <label className="toggle-row">
          <span>Combine Infill setiap 2 layer (lebih cepat)</span>
          <input
            type="checkbox"
            checked={settings.combineInfill}
            onChange={(e) => set('combineInfill', e.target.checked)}
          />
        </label>
      </div>
    </>
  );
}
