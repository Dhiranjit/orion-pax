export type CoreState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'transform';

export type LinkStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface CoreTelemetry {
  state: CoreState;
  statusLabel: string;
  tiltDeg: number;
  azimuthDeg: number;
  resonanceHz: number;
  axialSpread: number;
  audioLevel: number;
}
