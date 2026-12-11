import React, { useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, Volume2, VolumeX, FolderOpen } from 'lucide-react';

/**
 * Compact Industrial BGM Player for Mikon Slicer.
 * - Automatically plays `./bgm.mp3` if present in public/ or public_html/slicer/.
 * - Allows picking any local MP3/WAV/OGG file directly in the browser.
 * - Falls back to a built-in Web Audio acid-jazz synth loop when `./bgm.mp3` is not uploaded yet.
 */
export default function BgmPlayer() {
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(0.35);
  const [trackName, setTrackName] = useState('BGM: Last Surprise');
  const [hasAudioFile, setHasAudioFile] = useState(false);

  const audioRef = useRef(null);
  const fileInputRef = useRef(null);
  const synthRef = useRef(null);

  // Check if ./bgm.mp3 exists on server
  useEffect(() => {
    fetch('./bgm.mp3', { method: 'HEAD' })
      .then((res) => {
        if (res.ok && (res.headers.get('content-type') || '').includes('audio')) {
          setHasAudioFile(true);
          if (audioRef.current) audioRef.current.src = './bgm.mp3';
        }
      })
      .catch(() => {});
  }, []);

  // Sync volume & mute to <audio> and Web Audio synth
  useEffect(() => {
    const effVol = muted ? 0 : volume;
    if (audioRef.current) {
      audioRef.current.volume = effVol;
    }
    if (synthRef.current?.masterGain) {
      synthRef.current.masterGain.gain.value = effVol * 0.28;
    }
  }, [volume, muted]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopSynth();
    };
  }, []);

  const startSynth = () => {
    stopSynth();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    masterGain.gain.value = (muted ? 0 : volume) * 0.28;
    masterGain.connect(ctx.destination);

    // Acid-jazz / funk inspired chord progression (original royalty-free loop, 122 BPM)
    const chords = [
      [220.0, 261.63, 329.63, 392.0], // Am7
      [246.94, 293.66, 349.23, 440.0], // Bm7b5
      [196.0, 246.94, 293.66, 369.99], // Gmaj7
      [164.81, 207.65, 246.94, 329.63], // E7
    ];
    const bassLine = [110.0, 110.0, 123.47, 130.81, 98.0, 98.0, 82.41, 98.0];
    let step = 0;

    const playStep = () => {
      const now = ctx.currentTime;
      const chord = chords[Math.floor(step / 2) % chords.length];
      const bassFreq = bassLine[step % bassLine.length];

      // Funk bass note
      const bassOsc = ctx.createOscillator();
      const bassGain = ctx.createGain();
      bassOsc.type = 'triangle';
      bassOsc.frequency.setValueAtTime(bassFreq, now);
      bassGain.gain.setValueAtTime(0.35, now);
      bassGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      bassOsc.connect(bassGain);
      bassGain.connect(masterGain);
      bassOsc.start(now);
      bassOsc.stop(now + 0.45);

      // Electric piano stab on syncopated beats
      if (step % 2 === 0) {
        chord.forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);
          gain.gain.setValueAtTime(0.12, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.85);
          osc.connect(gain);
          gain.connect(masterGain);
          osc.start(now);
          osc.stop(now + 0.88);
        });
      }

      step++;
    };

    playStep();
    const timer = setInterval(playStep, 490);
    synthRef.current = { ctx, masterGain, timer };
  };

  const stopSynth = () => {
    if (synthRef.current) {
      clearInterval(synthRef.current.timer);
      try {
        synthRef.current.ctx.close();
      } catch {}
      synthRef.current = null;
    }
  };

  const togglePlay = async () => {
    if (playing) {
      if (audioRef.current) audioRef.current.pause();
      stopSynth();
      setPlaying(false);
      return;
    }

    if (hasAudioFile && audioRef.current) {
      try {
        audioRef.current.volume = muted ? 0 : volume;
        await audioRef.current.play();
        setPlaying(true);
        return;
      } catch {}
    }

    // Fallback to built-in acid-jazz synth groove
    startSynth();
    setPlaying(true);
  };

  const handlePickFile = async (file) => {
    if (!file || !audioRef.current) return;
    stopSynth();
    const url = URL.createObjectURL(file);
    audioRef.current.src = url;
    audioRef.current.volume = muted ? 0 : volume;
    setHasAudioFile(true);
    setTrackName(file.name.replace(/\.[^.]+$/, ''));
    try {
      await audioRef.current.play();
      setPlaying(true);
    } catch {}
  };

  return (
    <div className="bgm-pill" title="Background Music — taruh bgm.mp3 di public_html/slicer/ atau pilih file MP3 lokal">
      <audio ref={audioRef} loop preload="none" />
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          handlePickFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      <button
        type="button"
        className={`bgm-btn ${playing ? 'playing' : ''}`}
        onClick={togglePlay}
        title={playing ? 'Pause BGM' : 'Play BGM'}
      >
        {playing ? <Pause size={12} /> : <Play size={12} />}
      </button>

      <span className="bgm-title mono">
        <Music size={11} style={{ color: 'var(--accent-gold)', flexShrink: 0 }} />
        <span>{hasAudioFile ? trackName : 'Acid-Jazz BGM'}</span>
      </span>

      <button
        type="button"
        className="bgm-btn"
        onClick={() => setMuted((m) => !m)}
        title={muted ? 'Unmute' : 'Mute'}
      >
        {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
      </button>

      <input
        type="range"
        className="bgm-vol"
        min="0"
        max="1"
        step="0.05"
        value={muted ? 0 : volume}
        onChange={(e) => {
          setMuted(false);
          setVolume(Number(e.target.value));
        }}
        title="Volume BGM"
      />

      <button
        type="button"
        className="bgm-btn"
        onClick={() => fileInputRef.current?.click()}
        title="Pilih file MP3 (misal Last Surprise.mp3)"
      >
        <FolderOpen size={12} />
      </button>
    </div>
  );
}
