export type CoreState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'transform';

export interface CoreTelemetry {
  state: CoreState;
  statusLabel: string;
  tiltDeg: number;
  azimuthDeg: number;
  resonanceHz: number;
  axialSpread: number;
  audioLevel: number;
}
