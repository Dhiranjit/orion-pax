import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CommandBar } from './components/CommandBar';
import { OrbitalCore, type OrbitalCoreHandle } from './components/OrbitalCore';
import { MicAnalyser, type AudioInputMode } from './engine/micAnalyser';
import { soundEngine } from './engine/soundEngine';
import type { CoreState, CoreTelemetry } from './types/hud';
import './App.css';

function App() {
  const [coreState, setCoreState] = useState<CoreState>('idle');
  const [audioActive, setAudioActive] = useState(false);
  const [audioMode, setAudioMode] = useState<AudioInputMode>('simulated');
  const [sfxEnabled, setSfxEnabled] = useState(false);
  const [telemetry, setTelemetry] = useState<CoreTelemetry | null>(null);

  const audioLevelRef = useRef(0);
  const engineHandleRef = useRef<OrbitalCoreHandle | null>(null);
  const micRef = useRef<MicAnalyser | null>(null);
  const promptTimersRef = useRef<number[]>([]);

  const clearPromptTimers = useCallback(() => {
    for (const id of promptTimersRef.current) {
      window.clearTimeout(id);
    }
    promptTimersRef.current = [];
  }, []);

  useEffect(() => {
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (audioActive && micRef.current) {
        audioLevelRef.current = micRef.current.sample(dt);
      } else if (coreState === 'speaking') {
        const t = now * 0.001;
        const cadence = Math.max(0, Math.sin(t * 7.8) * 0.55 + Math.sin(t * 14.3) * 0.35);
        const envelope = 0.45 + 0.55 * Math.sin(t * 2.4);
        audioLevelRef.current = Math.min(0.95, cadence * envelope + 0.12);
      } else {
        audioLevelRef.current *= 0.85;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [audioActive, coreState]);

  useEffect(() => {
    const onKeyDown = async (e: KeyboardEvent) => {
      if (e.key !== 'F11') return;
      e.preventDefault();
      if ('__TAURI_INTERNALS__' in window) {
        const win = getCurrentWindow();
        await win.setFullscreen(!(await win.isFullscreen()));
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return () => {
      clearPromptTimers();
      micRef.current?.stop();
    };
  }, [clearPromptTimers]);

  const handleToggleAudio = useCallback(async () => {
    clearPromptTimers();
    if (audioActive) {
      micRef.current?.stop();
      micRef.current = null;
      setAudioActive(false);
      setCoreState('idle');
      soundEngine.playStateShift();
      return;
    }

    const mic = new MicAnalyser();
    micRef.current = mic;
    const mode = await mic.start();
    setAudioMode(mode);
    setAudioActive(true);
    setCoreState('listening');
    soundEngine.playStateShift();
  }, [audioActive, clearPromptTimers]);

  const handleToggleSfx = useCallback(() => {
    setSfxEnabled((prev) => {
      const next = !prev;
      soundEngine.setEnabled(next);
      return next;
    });
  }, []);

  const handleSelectState = useCallback(
    (next: CoreState) => {
      clearPromptTimers();
      if (audioActive && next !== 'listening') {
        micRef.current?.stop();
        micRef.current = null;
        setAudioActive(false);
      }
      if (next === 'transform') {
        setCoreState('transform');
        engineHandleRef.current?.transform();
        return;
      }
      setCoreState(next);
      soundEngine.playStateShift();
    },
    [audioActive, clearPromptTimers],
  );

  const handleTriggerTransform = useCallback(() => {
    clearPromptTimers();
    if (audioActive) {
      micRef.current?.stop();
      micRef.current = null;
      setAudioActive(false);
    }
    setCoreState('transform');
    engineHandleRef.current?.transform();
  }, [audioActive, clearPromptTimers]);

  const handleSubmitPrompt = useCallback(
    (prompt: string) => {
      clearPromptTimers();
      if (audioActive) {
        micRef.current?.stop();
        micRef.current = null;
        setAudioActive(false);
      }

      const lower = prompt.toLowerCase();
      if (lower === '/transform' || lower === 'transform') {
        handleTriggerTransform();
        return;
      }
      if (lower === '/scale-wave' || lower === '/surface-wave' || lower === 'ripple') {
        engineHandleRef.current?.ripple();
        return;
      }

      setCoreState('thinking');
      soundEngine.playStateShift();

      const t1 = window.setTimeout(() => {
        setCoreState('speaking');
        soundEngine.playPulse();
      }, 1450);

      const t2 = window.setTimeout(() => {
        setCoreState('idle');
      }, 3900);

      promptTimersRef.current = [t1, t2];
    },
    [audioActive, clearPromptTimers, handleTriggerTransform],
  );

  return (
    <div className="hud-root">
      <OrbitalCore
        coreState={coreState}
        telemetry={telemetry}
        audioLevelRef={audioLevelRef}
        engineHandleRef={engineHandleRef}
        onServoTick={() => soundEngine.playServoTick()}
        onPulse={() => soundEngine.playPulse()}
        onTransform={() => soundEngine.playTransform()}
        onTransformComplete={() => setCoreState('idle')}
        onTelemetry={setTelemetry}
      />

      <div className="hud-overlay">
        <CommandBar
          coreState={coreState}
          audioActive={audioActive}
          audioModeLabel={audioMode}
          sfxEnabled={sfxEnabled}
          onSubmitPrompt={handleSubmitPrompt}
          onSelectState={handleSelectState}
          onTriggerRipple={() => engineHandleRef.current?.ripple()}
          onTriggerPulse={() => engineHandleRef.current?.pulse()}
          onTriggerTransform={handleTriggerTransform}
          onResetView={() => engineHandleRef.current?.resetView()}
          onToggleAudio={handleToggleAudio}
          onToggleSfx={handleToggleSfx}
        />
      </div>
    </div>
  );
}

export default App;
