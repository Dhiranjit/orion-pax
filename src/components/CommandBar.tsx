import { useEffect, useRef, useState } from 'react';
import type { CoreState, LinkStatus } from '../types/hud';

interface CommandBarProps {
  coreState: CoreState;
  linkStatus: LinkStatus;
  audioActive: boolean;
  sfxEnabled: boolean;
  userCaption: string;
  assistantCaption: string;
  linkError: string | null;
  onSubmitPrompt: (prompt: string) => void;
  onSelectState: (state: CoreState) => void;
  onTriggerRipple: () => void;
  onTriggerPulse: () => void;
  onTriggerTransform: () => void;
  onResetView: () => void;
  onToggleAudio: () => void;
  onToggleSfx: () => void;
}

const LINK_LABELS: Record<LinkStatus, string> = {
  disconnected: 'Neural link standby',
  connecting: 'Connecting to Orion backend…',
  connected: 'Neural link online (Gemini Live)',
  error: 'Neural link offline',
};

const STATE_BUTTONS: { id: CoreState; label: string }[] = [
  { id: 'idle', label: 'IDLE' },
  { id: 'listening', label: 'LISTEN' },
  { id: 'thinking', label: 'THINK' },
  { id: 'speaking', label: 'SPEAK' },
  { id: 'transform', label: 'TRANSFORM' },
];

export function CommandBar({
  coreState,
  linkStatus,
  audioActive,
  sfxEnabled,
  userCaption,
  assistantCaption,
  linkError,
  onSubmitPrompt,
  onSelectState,
  onTriggerRipple,
  onTriggerPulse,
  onTriggerTransform,
  onResetView,
  onToggleAudio,
  onToggleSfx,
}: CommandBarProps) {
  const [input, setInput] = useState('');
  const [showSysTray, setShowSysTray] = useState(false);
  const [showCmdChips, setShowCmdChips] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape') {
        inputRef.current?.blur();
        setShowCmdChips(false);
        setShowSysTray(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    onSubmitPrompt(trimmed);
    setInput('');
    setShowCmdChips(false);
  };

  const runQuickCmd = (cmd: string) => {
    setShowCmdChips(false);
    if (cmd === 'transform') {
      onTriggerTransform();
      return;
    }
    if (cmd === 'ripple') {
      onTriggerRipple();
      return;
    }
    if (cmd === 'voice test') {
      onToggleAudio();
      return;
    }
    onSubmitPrompt(cmd);
  };

  const hasCaptions = Boolean(linkError || userCaption || assistantCaption);

  return (
    <div className="command-dock">
      {hasCaptions && (
        <div className="caption-strip" role="status" aria-live="polite">
          {linkError && <div className="caption-error">ERR // {linkError}</div>}
          {userCaption && (
            <div className="caption-line caption-line--user">
              <span className="caption-tag">YOU</span>
              <span className="caption-text">{userCaption}</span>
            </div>
          )}
          {assistantCaption && (
            <div className="caption-line caption-line--assistant">
              <span className="caption-tag">ORION</span>
              <span className="caption-text">{assistantCaption}</span>
            </div>
          )}
        </div>
      )}

      {showSysTray && (
        <div className="core-tray" role="region" aria-label="Core Controls">
          <div className="tray-group">
            {STATE_BUTTONS.map((btn) => (
              <button
                key={btn.id}
                type="button"
                className={`tray-btn ${coreState === btn.id ? 'is-active' : ''} ${btn.id === 'transform' ? 'tray-btn--accent' : ''}`}
                onClick={() => onSelectState(btn.id)}
              >
                {btn.label}
              </button>
            ))}
          </div>
          <div className="tray-group">
            <button type="button" className="tray-btn tray-btn--accent" onClick={onTriggerRipple}>
              SCALE_WAVE
            </button>
            <button type="button" className="tray-btn" onClick={onTriggerPulse}>
              PULSE
            </button>
            <button type="button" className="tray-btn" onClick={onResetView}>
              RESET_AXIS
            </button>
          </div>
          <div className="tray-hint">
            Drag to orbit · Click to ripple scales · Double-click to transform · Scroll to telescope rings
          </div>
        </div>
      )}

      {showCmdChips && (
        <div className="cmd-chips" role="region" aria-label="Quick Commands">
          <div className="tray-group">
            <span className="tray-hint">QUICK_CMDS:</span>
            <button
              type="button"
              className="tray-btn tray-btn--accent"
              onClick={() => runQuickCmd('transform')}
            >
              /transform
            </button>
            <button
              type="button"
              className="tray-btn"
              onClick={() => runQuickCmd('ripple')}
            >
              /scale-wave
            </button>
            <button
              type="button"
              className="tray-btn"
              onClick={() => runQuickCmd('Scan Cybertron archive telemetry')}
            >
              /scan archive
            </button>
            <button
              type="button"
              className="tray-btn"
              onClick={() => runQuickCmd('voice test')}
            >
              /voice test
            </button>
          </div>
        </div>
      )}

      <form className="command-bar" onSubmit={handleSubmit}>
        <span
          className={`link-dot link-dot--${linkStatus}`}
          title={LINK_LABELS[linkStatus]}
          aria-label={LINK_LABELS[linkStatus]}
        />
        <span className="command-chevron" aria-hidden="true">
          &gt;
        </span>
        <input
          ref={inputRef}
          type="text"
          className="command-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask Orion anything... [Ctrl + K]"
          aria-label="Ask Orion anything"
        />

        <div className="command-actions">
          <button
            type="button"
            className={`cmd-pill ${showCmdChips ? 'is-active' : ''}`}
            onClick={() => {
              setShowCmdChips((v) => !v);
              setShowSysTray(false);
              inputRef.current?.focus();
            }}
          >
            [CMD]
          </button>
          <button
            type="button"
            className={`cmd-pill ${showSysTray ? 'is-active' : ''}`}
            onClick={() => {
              setShowSysTray((v) => !v);
              setShowCmdChips(false);
            }}
            title="Core Animation & Scale Controls"
          >
            [SYS]
          </button>
          <button
            type="button"
            className={`cmd-pill ${audioActive ? 'is-active' : ''}`}
            aria-pressed={audioActive}
            onClick={onToggleAudio}
            title={audioActive ? 'Mute live microphone' : 'Start live voice session'}
          >
            [AUDIO]
          </button>
          <button
            type="button"
            className={`cmd-pill ${sfxEnabled ? 'is-active' : ''}`}
            aria-pressed={sfxEnabled}
            onClick={onToggleSfx}
            title="Toggle Procedural Cybertronian SFX"
          >
            [SFX]
          </button>
        </div>
      </form>
    </div>
  );
}
