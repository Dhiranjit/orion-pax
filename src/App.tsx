import { getCurrentWindow } from '@tauri-apps/api/window';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CommandBar } from './components/CommandBar';
import { OrbitalCore, type OrbitalCoreHandle } from './components/OrbitalCore';
import { AudioInput } from './engine/audioInput';
import { AudioPlayer } from './engine/audioPlayer';
import { OrionSession } from './engine/orionSession';
import { soundEngine } from './engine/soundEngine';
import type { CoreState, CoreTelemetry, LinkStatus } from './types/hud';
import './App.css';

const CAPTION_IDLE_CLEAR_MS = 8000;

function App() {
  const [coreState, setCoreState] = useState<CoreState>('idle');
  const [audioActive, setAudioActive] = useState(false);
  const [sfxEnabled, setSfxEnabled] = useState(false);
  const [telemetry, setTelemetry] = useState<CoreTelemetry | null>(null);
  const [linkStatus, setLinkStatus] = useState<LinkStatus>('disconnected');
  const [userCaption, setUserCaption] = useState('');
  const [assistantCaption, setAssistantCaption] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const audioLevelRef = useRef(0);
  const engineHandleRef = useRef<OrbitalCoreHandle | null>(null);
  const audioInputRef = useRef<AudioInput | null>(null);
  const audioPlayerRef = useRef<AudioPlayer | null>(null);
  const sessionRef = useRef<OrionSession | null>(null);

  const audioActiveRef = useRef(false);
  const turnFinishedRef = useRef(true);
  const spokeInTurnRef = useRef(false);
  const userCaptionDoneRef = useRef(true);
  const assistantCaptionDoneRef = useRef(true);
  const captionTimerRef = useRef<number | null>(null);

  const clearCaptionTimer = useCallback(() => {
    if (captionTimerRef.current !== null) {
      window.clearTimeout(captionTimerRef.current);
      captionTimerRef.current = null;
    }
  }, []);

  const scheduleCaptionClear = useCallback(() => {
    clearCaptionTimer();
    captionTimerRef.current = window.setTimeout(() => {
      setUserCaption('');
      setAssistantCaption('');
      userCaptionDoneRef.current = true;
      assistantCaptionDoneRef.current = true;
    }, CAPTION_IDLE_CLEAR_MS);
  }, [clearCaptionTimer]);

  const stopMic = useCallback((notifyEnd: boolean) => {
    if (audioInputRef.current) {
      audioInputRef.current.stop();
      audioInputRef.current = null;
    }
    if (audioActiveRef.current) {
      audioActiveRef.current = false;
      setAudioActive(false);
      if (notifyEnd) {
        sessionRef.current?.sendAudioEnd();
      }
    }
  }, []);

  // Initialize shared AudioPlayer and OrionSession once
  useEffect(() => {
    const player = new AudioPlayer(() => {
      if (turnFinishedRef.current) {
        spokeInTurnRef.current = false;
        setCoreState(audioActiveRef.current ? 'listening' : 'idle');
        scheduleCaptionClear();
      }
    });
    audioPlayerRef.current = player;

    const session = new OrionSession({
      onStatusChange: (status) => {
        setLinkStatus(status);
        if (status === 'connected') {
          setLinkError(null);
        }
      },
      onAudioChunk: (pcm24k) => {
        clearCaptionTimer();
        if (!spokeInTurnRef.current) {
          spokeInTurnRef.current = true;
          turnFinishedRef.current = false;
          setCoreState('speaking');
          soundEngine.playPulse();
        }
        player.enqueue(pcm24k);
      },
      onTranscript: (role, text, finished) => {
        clearCaptionTimer();
        if (role === 'user') {
          if (userCaptionDoneRef.current) {
            setUserCaption(text.trimStart());
            setAssistantCaption('');
            assistantCaptionDoneRef.current = true;
            userCaptionDoneRef.current = false;
          } else {
            setUserCaption((prev) => prev + text);
          }
          if (finished) {
            userCaptionDoneRef.current = true;
          }
        } else {
          if (assistantCaptionDoneRef.current) {
            setAssistantCaption(text.trimStart());
            assistantCaptionDoneRef.current = false;
          } else {
            setAssistantCaption((prev) => prev + text);
          }
          if (finished) {
            assistantCaptionDoneRef.current = true;
          }
        }
      },
      onTurnComplete: () => {
        turnFinishedRef.current = true;
        userCaptionDoneRef.current = true;
        assistantCaptionDoneRef.current = true;
        if (!player.isPlaying()) {
          spokeInTurnRef.current = false;
          setCoreState(audioActiveRef.current ? 'listening' : 'idle');
          scheduleCaptionClear();
        }
      },
      onInterrupted: () => {
        player.flush();
        turnFinishedRef.current = true;
        spokeInTurnRef.current = false;
        assistantCaptionDoneRef.current = true;
        setCoreState(audioActiveRef.current ? 'listening' : 'idle');
      },
      onError: (message) => {
        setLinkError(message);
        player.flush();
        turnFinishedRef.current = true;
        spokeInTurnRef.current = false;
        setCoreState(audioActiveRef.current ? 'listening' : 'idle');
      },
    });
    sessionRef.current = session;

    return () => {
      clearCaptionTimer();
      stopMic(false);
      session.disconnect();
      player.dispose();
      sessionRef.current = null;
      audioPlayerRef.current = null;
    };
  }, [clearCaptionTimer, scheduleCaptionClear, stopMic]);

  // Real-time audio amplitude loop driving OrbitalCore for both Orion's voice and user's mic
  useEffect(() => {
    let rafId = 0;

    const tick = () => {
      const player = audioPlayerRef.current;
      const mic = audioInputRef.current;

      if (player && player.isPlaying()) {
        audioLevelRef.current = player.sampleLevel();
      } else if (audioActiveRef.current && mic) {
        audioLevelRef.current = mic.sampleLevel();
      } else {
        audioLevelRef.current *= 0.85;
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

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

  const handleToggleAudio = useCallback(async () => {
    if (audioActiveRef.current) {
      stopMic(true);
      if (!audioPlayerRef.current?.isPlaying()) {
        setCoreState('idle');
      }
      soundEngine.playStateShift();
      return;
    }

    setLinkError(null);
    try {
      await audioPlayerRef.current?.unlock();
      await sessionRef.current?.connect();

      const mic = new AudioInput();
      audioInputRef.current = mic;
      await mic.start((pcm16k) => {
        sessionRef.current?.sendAudio(pcm16k);
      });

      audioActiveRef.current = true;
      setAudioActive(true);
      if (!audioPlayerRef.current?.isPlaying()) {
        setCoreState('listening');
      }
      soundEngine.playStateShift();
    } catch (err) {
      stopMic(false);
      const message = err instanceof Error ? err.message : 'Unable to start audio session.';
      setLinkError(message);
      setCoreState('idle');
    }
  }, [stopMic]);

  const handleToggleSfx = useCallback(() => {
    setSfxEnabled((prev) => {
      const next = !prev;
      soundEngine.setEnabled(next);
      return next;
    });
  }, []);

  const handleSelectState = useCallback(
    (next: CoreState) => {
      if (audioActiveRef.current && next !== 'listening') {
        stopMic(true);
      }
      if (next === 'transform') {
        setCoreState('transform');
        engineHandleRef.current?.transform();
        return;
      }
      setCoreState(next);
      soundEngine.playStateShift();
    },
    [stopMic],
  );

  const handleTriggerTransform = useCallback(() => {
    stopMic(true);
    audioPlayerRef.current?.flush();
    setCoreState('transform');
    engineHandleRef.current?.transform();
  }, [stopMic]);

  const handleSubmitPrompt = useCallback(
    async (prompt: string) => {
      const lower = prompt.toLowerCase();
      if (lower === '/transform' || lower === 'transform') {
        handleTriggerTransform();
        return;
      }
      if (lower === '/scale-wave' || lower === '/surface-wave' || lower === 'ripple') {
        engineHandleRef.current?.ripple();
        return;
      }

      clearCaptionTimer();
      setLinkError(null);
      setUserCaption(prompt);
      setAssistantCaption('');
      userCaptionDoneRef.current = true;
      assistantCaptionDoneRef.current = true;

      audioPlayerRef.current?.flush();
      spokeInTurnRef.current = false;
      turnFinishedRef.current = false;
      setCoreState('thinking');
      soundEngine.playStateShift();

      try {
        await audioPlayerRef.current?.unlock();
        await sessionRef.current?.connect();
        sessionRef.current?.sendText(prompt);
      } catch (err) {
        turnFinishedRef.current = true;
        const message = err instanceof Error ? err.message : 'Failed to send prompt.';
        setLinkError(message);
        setCoreState(audioActiveRef.current ? 'listening' : 'idle');
      }
    },
    [clearCaptionTimer, handleTriggerTransform],
  );

  return (
    <div className="hud-root">
      <OrbitalCore
        coreState={coreState}
        linkStatus={linkStatus}
        telemetry={telemetry}
        audioLevelRef={audioLevelRef}
        engineHandleRef={engineHandleRef}
        onServoTick={() => soundEngine.playServoTick()}
        onPulse={() => soundEngine.playPulse()}
        onTransform={() => soundEngine.playTransform()}
        onTransformComplete={() =>
          setCoreState(audioActiveRef.current ? 'listening' : 'idle')
        }
        onTelemetry={setTelemetry}
      />

      <div className="hud-overlay">
        <CommandBar
          coreState={coreState}
          linkStatus={linkStatus}
          audioActive={audioActive}
          sfxEnabled={sfxEnabled}
          userCaption={userCaption}
          assistantCaption={assistantCaption}
          linkError={linkError}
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
