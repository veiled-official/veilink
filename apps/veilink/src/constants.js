export const PATH_VERSION = 'v4';

export const VERSION = Object.freeze({
  semver: '0.1.0',
  major: 0,
  minor: 1,
  patch: 0,
  preRelease: null,
  build: null,
});

export const GatewayEvents = Object.freeze({
  TRACK_START: 'TrackStartEvent',
  TRACK_END: 'TrackEndEvent',
  TRACK_EXCEPTION: 'TrackExceptionEvent',
  TRACK_STUCK: 'TrackStuckEvent',
  WEBSOCKET_CLOSED: 'WebSocketClosedEvent',
});

export const GatewayOps = Object.freeze({
  READY: 'ready',
  PLAYER_UPDATE: 'playerUpdate',
  STATS: 'stats',
  EVENT: 'event',
  VEILED_SIGNAL: 'veiledSignal',
  VEILED_SIGNAL_RESULT: 'veiledSignalResult',
  VEILED_SIGNAL_EVENT: 'veiledSignalEvent',
});

export const EndReasons = Object.freeze({
  FINISHED: 'finished',
  LOAD_FAILED: 'loadFailed',
  STOPPED: 'stopped',
  REPLACED: 'replaced',
  CLEANUP: 'cleanup',
});

export const Severity = Object.freeze({
  COMMON: 'common',
  SUSPICIOUS: 'suspicious',
  FAULT: 'fault',
});

export const SAMPLE_RATE = 48_000;
export const CHANNELS = 2;
export const FRAME_MS = 20;
export const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000;
export const FRAME_BYTES = FRAME_SAMPLES * CHANNELS * 2;
