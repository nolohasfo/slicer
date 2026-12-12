import React from 'react';
import {
  Printer,
  Flame,
  Sliders,
  Layers,
  Palette,
  Waves,
  FileEdit,
  Plus,
  Trash2,
  Sparkles,
  LogOut,
  Bookmark,
  Save,
} from 'lucide-react';

export default function SlicePanel({
  activeTab = 'file', // 'file' | 'printer' | 'slice'
  config,
  settings,
  onChange,
  onSelectFilament,
  onSelectPreset,
  outputBaseName,
  onOutputBaseNameChange,
  hasEmbeddedColors = false,
  userPresets = [],
  onSaveUserPreset,
  onApplyUserPreset,
  onDeleteUserPreset,
}) {
  const [newPresetName, setNewPresetName] = React.useState('');
  const selectedPrinter = config.printers.find((p) => p.id === settings.printerId) || config.printers[0];
  const selectedFilament = config.filaments.find((f) => f.id === settings.filamentId) || config.filaments[0];

  const set = (key, val) => onChange({ ...settings, [key]: val });

  const updateSlotColor = (slotIdx, color) => {
    const nextSlots = (settings.amsSlots || []).map((s) =>
      s.slot === slotIdx ? { ...s, color } : s
    );
    set('amsSlots', nextSlots);
  };

  const addColorBand = () => {
    const current = settings.colorBands || [];
    const lastZ = current.length ? Number(current[current.length - 1].minZ) : 0;
    const nextSlot = current.length % 4;
    set('colorBands', [
      ...current,
      { id: Date.now() + Math.random(), minZ: current.length === 0 ? 0 : lastZ + 5, slot: nextSlot },
    ]);
  };

  const updateBand = (id, patch) => {
    set(
      'colorBands',
      (settings.colorBands || []).map((b) => (b.id === id ? { ...b, ...patch } : b))
    );
  };

  const removeBand = (id) => {
    set(
      'colorBands',
      (settings.colorBands || []).filter((b) => b.id !== id)
    );
  };

  if (activeTab === 'file') {
    return (
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <FileEdit size={14} /> Nama File Output (.gcode)
          </span>
          <span className="watermark-tag">Mikon Slicer</span>
        </div>
        <div className="field">
          <input
            type="text"
            className="mono"
            placeholder="Contoh: casing_proyek_v1 (kosong = nama STL)"
            value={outputBaseName}
            onChange={(e) => onOutputBaseNameChange(e.target.value)}
          />
          <div className="note-text">
            Otomatis ditambah <span className="mono">_bed1, _bed2</span> jika dipecah beberapa bed.
          </div>
        </div>
      </div>
    );
  }

  if (activeTab === 'printer') {
    return (
      <>
        {/* 1. Pilihan Printer (Hanya 4 Printer) */}
        <div className="section-card">
          <div className="section-title">
            <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Printer size={14} /> Pilih Printer
            </span>
            {selectedPrinter && (
              <span className="gold-readout">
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
                  {p.name} ({p.bedX}×{p.bedY} mm)
                </option>
              ))}
            </select>
          </div>
          {selectedPrinter && (
            <div className="note-text">
              {selectedPrinter.extruder} · Retract {selectedPrinter.retractionLength} mm · Max Flow{' '}
              {selectedPrinter.defaults.maxVolumetricFlow} mm³/s
              {selectedPrinter.supportsAms ? ' · Support AMS Lite (4 Warna)' : ''}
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
              <span className="gold-readout">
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
      </>
    );
  }

  // activeTab === 'slice'
  return (
    <>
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

      {/* 3b. Preset Slicing Pribadi User */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Bookmark size={14} /> Preset Pribadi Saya ({userPresets.length})
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="text"
            placeholder="Nama preset (mis: PLA+ Casing Cepat)"
            value={newPresetName}
            onChange={(e) => setNewPresetName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            style={{ whiteSpace: 'nowrap' }}
            disabled={!newPresetName.trim() || !onSaveUserPreset}
            onClick={() => {
              onSaveUserPreset(newPresetName.trim());
              setNewPresetName('');
            }}
          >
            <Save size={12} /> Simpan
          </button>
        </div>
        {userPresets.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {userPresets.map((up) => (
              <div
                key={up.id}
                className={`storage-item ${settings.presetId === up.id ? 'active' : ''}`}
                style={{ padding: '6px 9px', cursor: 'pointer' }}
                onClick={() => onApplyUserPreset && onApplyUserPreset(up)}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 600 }}>{up.name}</div>
                  <div className="note-text mono">
                    {up.settings?.layerHeight}mm · {up.settings?.wallLoops}w · {up.settings?.infillDensity}% · {up.settings?.nozzleTemp}°C
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: '0 6px', height: 24 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteUserPreset && onDeleteUserPreset(up.id);
                  }}
                  title="Hapus preset pribadi"
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 4. Detail Parameter Slicing + Easy-Remove Support + Auto Brim/Support */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={14} /> Parameter Slicing & Easy-Remove Support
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
            <label>Brim Manual (mm)</label>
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
          <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <Sparkles size={13} style={{ color: 'var(--accent-gold)' }} />
            Auto Deteksi Brim & Support per Objek
          </span>
          <input
            type="checkbox"
            checked={settings.autoBrimSupport}
            onChange={(e) => set('autoBrimSupport', e.target.checked)}
          />
        </label>

        <label className="toggle-row">
          <span>Paksa Support (Easy-Remove Tree, Z-gap 0.24mm)</span>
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

      {/* 5. Auto-Eject (Nozzle Dorong Hasil Print Setelah Bed Dingin) */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <LogOut size={14} /> Auto-Eject (Dorong Hasil Print)
          </span>
          <span className="badge-mini ok">Cool & Push</span>
        </div>

        <label className="toggle-row">
          <span>Dorong otomatis setelah jeda pendinginan</span>
          <input
            type="checkbox"
            checked={settings.enableAutoEject}
            onChange={(e) => set('enableAutoEject', e.target.checked)}
          />
        </label>

        {settings.enableAutoEject && (
          <div className="field-grid-3">
            <div className="field">
              <label>Tunggu (menit)</label>
              <input
                type="number"
                min="1"
                max="60"
                value={settings.ejectWaitMin}
                onChange={(e) => set('ejectWaitMin', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Tinggi Z (mm)</label>
              <input
                type="number"
                step="0.5"
                min="1.5"
                max="20"
                value={settings.ejectSweepZ}
                onChange={(e) => set('ejectSweepZ', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Sapuan (x)</label>
              <input
                type="number"
                min="1"
                max="3"
                value={settings.ejectPasses}
                onChange={(e) => set('ejectPasses', Number(e.target.value))}
              />
            </div>
          </div>
        )}
        <div className="note-text">
          Heater mati, fan 100% selama <span className="mono">{settings.ejectWaitMin} menit</span> (<span className="mono">G4</span> timer), lalu nozzle turun ke <span className="mono">Z={settings.ejectSweepZ}mm</span> dan mendorong hasil print ke depan hingga lepas.
        </div>
      </div>

      {/* 6. AMS Multi-Color System */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Palette size={14} /> AMS Multi-Warna (Warnai di Web)
          </span>
          <span className="gold-readout">
            {selectedPrinter?.supportsAms ? 'Bambu AMS (T0–T3)' : 'Manual M600'}
          </span>
        </div>

        <label className="toggle-row">
          <span>Aktifkan Multi-Warna AMS</span>
          <input
            type="checkbox"
            checked={settings.amsEnabled}
            onChange={(e) => set('amsEnabled', e.target.checked)}
          />
        </label>

        {hasEmbeddedColors && (
          <div className="alert alert-ok" style={{ padding: '6px 9px', fontSize: 11.5 }}>
            Terdeteksi warna bawaan di file STL! Anda bisa langsung aktifkan AMS.
          </div>
        )}

        {settings.amsEnabled && (
          <>
            <div className="ams-slots">
              {(settings.amsSlots || []).map((s) => (
                <div key={s.slot} className="ams-slot-card">
                  <input
                    type="color"
                    value={s.color}
                    onChange={(e) => updateSlotColor(s.slot, e.target.value)}
                    title={`Pilih warna Slot ${s.slot + 1}`}
                  />
                  <span className="mono">Slot {s.slot + 1}</span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="note-text">Pewarnaan per Ketinggian Z (mm):</span>
              <button type="button" className="btn btn-sm" onClick={addColorBand}>
                <Plus size={12} /> Tambah Warna
              </button>
            </div>

            {(settings.colorBands || []).map((band) => (
              <div key={band.id} className="band-row">
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={band.minZ}
                  onChange={(e) => updateBand(band.id, { minZ: Number(e.target.value) })}
                  title="Mulai di ketinggian Z (mm)"
                />
                <select
                  value={band.slot}
                  onChange={(e) => updateBand(band.id, { slot: Number(e.target.value) })}
                >
                  {(settings.amsSlots || []).map((s) => (
                    <option key={s.slot} value={s.slot}>
                      Slot {s.slot + 1} ({s.color})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-sm"
                  style={{ padding: 5 }}
                  onClick={() => removeBand(band.id)}
                  title="Hapus band warna"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      {/* 7. Non-Planar System */}
      <div className="section-card">
        <div className="section-title">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Waves size={14} /> Non-Planar System
          </span>
          <span className="badge-mini info">3D Z-Contour</span>
        </div>

        <label className="toggle-row">
          <span>Aktifkan Non-Planar Top Smoothing</span>
          <input
            type="checkbox"
            checked={settings.enableNonPlanar}
            onChange={(e) => set('enableNonPlanar', e.target.checked)}
          />
        </label>

        {settings.enableNonPlanar && (
          <div className="field-grid-3">
            <div className="field">
              <label>Amplitudo (mm)</label>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="1.2"
                value={settings.nonPlanarAmplitude}
                onChange={(e) => set('nonPlanarAmplitude', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Max Sudut (°)</label>
              <input
                type="number"
                min="5"
                max="20"
                value={settings.nonPlanarMaxAngle}
                onChange={(e) => set('nonPlanarMaxAngle', Number(e.target.value))}
              />
            </div>
            <div className="field">
              <label>Mulai Z (%)</label>
              <input
                type="number"
                min="30"
                max="95"
                value={settings.nonPlanarStartPct}
                onChange={(e) => set('nonPlanarStartPct', Number(e.target.value))}
              />
            </div>
          </div>
        )}
        <div className="note-text">
          Menggerakkan sumbu X/Y/Z serentak pada permukaan atas dengan batas sudut aman nozzle untuk mengurangi garis layer.
        </div>
      </div>
    </>
  );
}
