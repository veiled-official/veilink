# Veilink

Veilink is a standalone audio server for Veiled bots. It follows the design of [NodeLink](https://github.com/PerformanC/NodeLink) and keeps the Lavalink v4 REST and WebSocket contract. The one difference is the output: Veilink sends audio to a Veiled voice lane, not to Discord voice.

The server lives in `apps/veilink/`. File paths in this README are relative to that folder.

## Requirements

- Node.js 22.13 or newer.
- `ffmpeg` and `ffprobe` on `PATH`.
- `yt-dlp` on `PATH` for YouTube, SoundCloud, Spotify matches and other sites. Run `yt-dlp -U` if YouTube stops working. Veilink runs `yt-dlp` with `--force-ipv4`, because YouTube can block the IPv6 address of a server.

## Setup

1. Install the dependencies:
   ```sh
   cd apps/veilink
   npm install
   ```
2. Copy the default config:
   ```sh
   cp config.default.js config.js
   ```
3. In `config.js`, change `server.password`.
4. Start the server:
   ```sh
   npm start
   ```
   Expected result: `Veilink listening on 0.0.0.0:2333. Sources: spotify, youtube, http, ytdlp.`
5. Stop the server with `Ctrl+C` or `SIGTERM`. Veilink destroys every player, leaves every voice lane, and closes the sockets before it exits.

Environment variables override the config file: `VEILINK_PASSWORD`, `VEILINK_PORT`, `VEILINK_HOST`, `VEILINK_LOG_LEVEL`, `VEILINK_LOG_DEBUG`, `VEILINK_LOG_FILE`, `VEILINK_YTDLP_COOKIES` (or `YTDLP_COOKIES`) and `VEILINK_CONFIG` (path to the config file).

## Tests

```sh
cd apps/veilink
npm test
```

The suite uses the built-in `node:test` runner. `test/integration.ffmpeg.test.js` needs `ffmpeg` and `ffprobe`. It skips itself when they are missing.

## Routes

Every request needs the `Authorization` header. Its value is the server password, or `Bearer <password>`.

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/version` | Server version as plain text |
| GET | `/v4/info` | Version, source managers, filters, voice transport |
| GET | `/v4/stats` | Players, uptime, memory, CPU. `frameStats` is `null` on REST |
| GET | `/v4/loadtracks?identifier=` | Resolve a URL, a path or a search (`ytsearch:`, `ytmsearch:`, `scsearch:`) |
| GET | `/v4/decodetrack?encodedTrack=` | Decode one encoded track |
| POST | `/v4/decodetracks` | Decode an array of encoded tracks |
| GET | `/v4/encodetrack?track=` | Encode one track info object (JSON in the query) |
| POST | `/v4/encodedtracks` | Encode an array of track info objects |
| PATCH | `/v4/sessions/:sessionId` | Set `resuming` and `timeout` (seconds) |
| GET | `/v4/sessions/:sessionId/players` | List the players of a session |
| GET | `/v4/sessions/:sessionId/players/:guildId` | Get one player |
| PATCH | `/v4/sessions/:sessionId/players/:guildId?noReplace=` | Create or update a player |
| DELETE | `/v4/sessions/:sessionId/players/:guildId` | Destroy a player and leave the voice lane |
| WS | `/v4/websocket` | One socket for each client |

Errors use the Lavalink shape: `{ timestamp, status, error, message, path, trace? }`. Add `?trace=true` to get a stack trace on server errors.

Route files follow the NodeLink naming rule. `src/api/sessions.id.players.js` serves `/v4/sessions/:id/players/:id`.

### Player PATCH body

| Field | Type | Effect |
| --- | --- | --- |
| `track.encoded` | string or `null` | Play this track. `null` stops playback |
| `track.identifier` | string | Load and play this identifier. It must load exactly one track |
| `track.userData` | object | Sent back in track events |
| `position` | ms | Start position for a new track, or a seek |
| `endTime` | ms or `null` | Stop the track at this position |
| `volume` | 0 to 1000 | Player volume. 100 is unchanged |
| `paused` | boolean | Pause or resume |
| `filters` | object | Replace all filters. See [Filters](#filters) |
| `voice` | object | Join a Veiled voice lane. See [Voice](#voice) |

`encodedTrack` and `identifier` at the top level still work as deprecated aliases. Veilink has no queue. The client sends the next track when it receives `TrackEndEvent`.

`guildId` in the path is any id the client picks for the player. Use the Veiled room id, so each room has one player.

## WebSocket

Connect to `/v4/websocket` with these headers:

| Header | Required | Value |
| --- | --- | --- |
| `Authorization` | yes | Server password |
| `User-Id` | yes | Bot user id (letters, digits, `_` or `-`, at most 128) |
| `Client-Name` | yes | For example `MyBot/1.0.0` |
| `Session-Id` | no | Resume a paused session |

Veilink sends these messages:

| `op` | `type` | When |
| --- | --- | --- |
| `ready` | | After connect. Has `resumed` and `sessionId` |
| `playerUpdate` | | Every `playback.playerUpdateInterval` ms while a track is loaded |
| `stats` | | After connect, then every `playback.statsUpdateInterval` ms |
| `event` | `TrackStartEvent` | The first audio of a track is ready |
| `event` | `TrackEndEvent` | `reason` is `finished`, `loadFailed`, `stopped`, `replaced` or `cleanup` |
| `event` | `TrackExceptionEvent` | The source or ffmpeg failed |
| `event` | `TrackStuckEvent` | No audio for `playback.trackStuckThresholdMs` |
| `event` | `WebSocketClosedEvent` | The Veiled voice connection failed or closed |
| `veiledSignal` | | Voice signaling for the bot to relay. See [Voice](#voice) |

### Session resume

1. Send `PATCH /v4/sessions/:id` with `{ "resuming": true, "timeout": 60 }`.
2. If the WebSocket drops, Veilink keeps the session and its players for `timeout` seconds. Audio keeps playing, because the media path goes directly from Veilink to the Veiled SFU. Veilink queues events.
3. Reconnect with the `Session-Id` header and the same `User-Id`. Veilink sends `ready` with `resumed: true`, replays the queued events, and sends a `playerUpdate` for each player.

If `resuming` is false, Veilink destroys the session and its players when the socket closes. A different `User-Id` cannot resume a session. Veilink destroys that session and creates a new one.

## Voice

### How Veiled voice works

1. `POST /voice/join` registers the bot's voice state with a `sessionId`.
2. `GET /voice/ice-servers?laneId=` returns the lane's STUN and TURN servers.
3. The Socket.IO event `voice:join-sfu` sends a werift SDP offer. The SFU returns an answer.
4. After ICE connects, `voice:state-change` reports `CONNECTED`, and `voice:produce` publishes the audio track. Veilink retries on `MID is not available` until DTLS finishes.
5. Veilink sends one Opus RTP packet every 20 ms (payload type 111, 48 kHz, stereo).

### The one-socket rule and the option Veilink uses

Veiled allows one gateway socket for each bot shard. The websocket service claims a shard lease for every socket that uses a bot token (`packages/websocket/src/bot/botShardLease.ts`). A second socket waits about 21 seconds, then fails with `This bot gateway shard is already connected`. The bot's own gateway socket must stay connected, so Veilink must not open a socket with the bot token.

**Veilink uses gateway relay signaling.** Veilink never opens a Socket.IO connection. It sends the four voice emits to the bot over the Veilink WebSocket as `veiledSignal` messages. The bot emits them on its own gateway socket and sends the answer back. The REST calls (`/voice/join`, `/voice/ice-servers`, `/voice/leave`) use the bot token over HTTP, which the shard lease does not count. The media goes directly from Veilink to the SFU over WebRTC.

This needs no server change. A bot can share its gateway socket with its own voice code in the same way.

A separate voice-only socket would need a server change, and Veilink does not do this. The websocket auth middleware would need a voice-scoped credential that skips the shard lease and allows only `voice:*` events. That change belongs in the Veiled server. It is not started.

### Voice payload

The `voice` field replaces the Discord voice-state update:

```json
{
  "voice": {
    "token": "<applicationId>.<secret>",
    "laneId": "<voice lane id>",
    "apiBase": "https://veiled.lol/api/v1",
    "gatewayUrl": "<url from GET /bots/gateway>",
    "sessionId": "<id of the bot's connected gateway socket>",
    "laneType": "ROOM"
  }
}
```

- `sessionId` must be `gatewaySocket.id` from the bot's own connected gateway socket. Veiled stores it with the voice state.
- `gatewayUrl` is checked and stored. Veilink does not dial it.
- `laneType` is `ROOM` or `STAGE`. The default is `ROOM`.
- Veilink never returns the token in player JSON.
- Bots cannot join DM or group calls, because those use end-to-end media encryption.

### Bot side

`client/veilinkRelay.js` has the relay for the bot. It relays only `voice:join-sfu`, `voice:produce`, `voice:state-change` and `voice:leave-sfu`. It refuses every other event. It forwards `voice:ice-candidate`, `voice:sfu-migrated` and the gateway `disconnect` to Veilink.

```js
import WebSocket from 'ws';
import { io } from 'socket.io-client';
import { attachVeilinkRelay, veiledVoicePayload } from './apps/veilink/client/veilinkRelay.js';

const gateway = io(gatewayUrl, { auth: { token: `Bot ${token}`, intents }, transports: ['websocket'] });
const veilink = new WebSocket('ws://localhost:2333/v4/websocket', {
  headers: { Authorization: '<password>', 'User-Id': botUserId, 'Client-Name': 'MyBot/1.0.0' },
});
attachVeilinkRelay({ veilinkSocket: veilink, gatewaySocket: gateway });

veilink.on('message', async (raw) => {
  const message = JSON.parse(raw);
  if (message.op !== 'ready') return;
  await fetch(`http://localhost:2333/v4/sessions/${message.sessionId}/players/${roomId}`, {
    method: 'PATCH',
    headers: { Authorization: '<password>', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      voice: veiledVoicePayload({ token, laneId, apiBase, gatewayUrl, gatewaySocket: gateway }),
      track: { identifier: 'ytsearch:never gonna give you up' },
    }),
  });
});
```

If the bot gateway disconnects, Veilink stops the player and leaves the lane. It does not rejoin by itself, for the same reason as the bot example: the server has no session fence on voice cleanup. Send a new `voice` update after the bot reconnects.

## Example bot

`example/bot/` is a Veiled bot that plays music through Veilink. It uses prefix commands only (`!play`). Set `BOT_PREFIX` in `.env` to use another prefix.

Prefix commands need the privileged `MESSAGE_CONTENT` intent. Without it, Veiled removes `content` from message events and from REST message reads, and the gateway refuses the connection. The app owner must request the intent in the Veiled developer portal, and Veiled must approve it.

1. Copy `example/bot/.env.example` to `example/bot/.env`. Set `VEILED_BOT_TOKEN` and `VEILINK_PASSWORD`.
2. Start Veilink with the same password:
   ```sh
   cd apps/veilink
   VEILINK_PASSWORD=<password> npm start
   ```
3. Start the bot:
   ```sh
   cd example/bot
   npm install
   npm start
   ```
   Expected result: `Veilink ready`, then `Gateway connected`. If the intent is not approved, the bot prints that and exits with code 1.
4. Join a voice channel in a room where the bot is installed, then send `!play <link or search>`.

Commands: `!play`, `!skip`, `!stop`, `!pause`, `!resume`, `!volume`, `!nightcore`, `!normal`, `!queue`, `!leave`, `!help`. The bot keeps the queue. Veilink plays one track at a time.

## Sources

Each source is one plugin file in `src/sources/`. `SourceManager` loads every file in that folder. It skips a source when `sources.<name>.enabled` is `false`.

| File | Handles | How |
| --- | --- | --- |
| `spotify.js` | `open.spotify.com/track/...` | Reads the title and artist from the Spotify page, then plays the best YouTube match. Albums, playlists and `spsearch:` are not supported |
| `youtube.js` | YouTube links, `ytsearch:`, `ytmsearch:` | `yt-dlp` |
| `local.js` | Absolute paths and `file://` URLs | `ffprobe` for title, artist and length. Disabled by default |
| `http.js` | Direct media URLs, by file extension or `Content-Type` | `ffprobe`, then `ffmpeg` reads the URL |
| `ytdlp.js` | Any other `http(s)` URL, `scsearch:` | `yt-dlp`. `sourceName` is the yt-dlp extractor, for example `bandcamp` |

A plain query without a prefix uses `search.defaultSource` (`youtube`).

To enable local files, set a folder. Without `basePath`, a client with the password can play any audio file that the Veilink process can read.

```js
sources: { local: { enabled: true, basePath: '/srv/music' } }
```

## Filters

Veilink decodes each track to 48 kHz stereo PCM with ffmpeg, runs the filters in JavaScript, applies the player volume, and encodes Opus with `opusscript`. A `filters` PATCH replaces all filters, as in Lavalink v4. Keys are case-insensitive, so NodeLink's `lowpass` and `highpass` also work.

Each filter has a test that measures its effect on a signal (`test/filters.core.test.js`, `test/filters.extra.test.js`).

| Filter | Parameters | Test proves |
| --- | --- | --- |
| `volume` | number 0 to 5 | Output level is scaled |
| `equalizer` | `[{ band: 0-14, gain: -0.25 to 1 }]` | Chosen band is boosted, other bands unchanged, `-0.25` cuts the band |
| `karaoke` | `level`, `monoLevel`, `filterBand`, `filterWidth` | Centre tone is removed, side tone is kept |
| `timescale` | `speed`, `pitch`, `rate` | Speed 2 halves length and keeps pitch. Pitch 2 doubles pitch and keeps length. Rate changes both |
| `tremolo` | `frequency`, `depth` | Envelope is modulated |
| `vibrato` | `frequency`, `depth` | Frequency is modulated and the level is kept |
| `rotation` | `rotationHz` | Energy moves between channels |
| `distortion` | `sin/cos/tanOffset`, `sin/cos/tanScale`, `offset`, `scale` | Harmonics are added |
| `channelMix` | `leftToLeft`, `leftToRight`, `rightToLeft`, `rightToRight` | Channels swap |
| `lowPass` | `smoothing` | High frequencies are cut |
| `highPass` | `smoothing` | Low frequencies are cut |
| `echo` | `delay` (ms), `feedback`, `mix` | Impulse repeats after the delay |
| `chorus` | `rate`, `depth`, `delay` (ms), `feedback`, `mix` | Modulated delayed copy is mixed in |
| `flanger` | `rate`, `depth`, `delay` (ms), `feedback`, `mix` | Modulated delayed copy is mixed in |
| `phaser` | `stages`, `rate`, `depth`, `feedback`, `mix`, `minFrequency`, `maxFrequency` | Tone level sweeps over time |
| `compressor` | `threshold` (dB), `ratio`, `attack` (s), `release` (s), `makeupGain` or `gain` (dB) | Loud signal is reduced, quiet signal is unchanged |
| `reverb` | `roomSize`, `damping`, `wetLevel`, `dryLevel`, `width`, `mix` | Impulse leaves a tail |
| `spatial` | `depth`, `rate` | Mono input becomes different in each channel |
| `tesseract` | `rotationHz` | Stereo field rotates |

These tests prove the effect, not a sample-exact match with NodeLink or Lavaplayer. The equalizer maps a band gain `g` to a peaking filter of `20·log10(1 + 4g)` dB. NodeLink's `phonograph` filter, its `alpha` animation fields, and `pluginFilters` are not implemented.

## Config

`config.default.js` holds every option. `config.js` overrides it. Values merge one key at a time.

| Section | Keys |
| --- | --- |
| `server` | `host`, `port`, `password`, `maxBodySize` |
| `logging` | `level` (`debug`, `info`, `warn`, `error`, `silent`), `color`, `redact`, `file.enabled`, `file.path`, `debug.<category>`, `debug.all` |
| `search` | `maxResults`, `defaultSource` |
| `playback` | `playerUpdateInterval`, `statsUpdateInterval`, `trackStuckThresholdMs`, `startBufferFrames`, `maxBufferFrames`, `resumeBufferFrames`, `opusBitrate` |
| `session` | `defaultResumeTimeoutSeconds` |
| `voice` | `signalTimeoutMs`, `iceGatherTimeoutMs`, `iceConnectTimeoutMs`, `produceMaxAttempts`, `produceRetryDelayMs` |
| `binaries` | `ytdlp`, `ffmpeg`, `ffprobe` |
| `ytdlp` | `cookies`: path to a Netscape `cookies.txt` file. YouTube asks a server IP to sign in, so a server needs cookies |
| `sources` | `<name>.enabled`, `local.basePath` |
| `filters` | `enabled.<filter>` |

## Logging

Veilink writes one line per log entry: time, level, category and message. The format follows NodeLink.

```
2026-12-06T21:30:11.229Z [DEBUG] [Sources] Loading tracks with identifier "ytsearch:never gonna give you up".
2026-12-06T21:30:12.712Z [DEBUG] [Sources] loadtracks "ytsearch:never gonna give you up" returned 10 search results in 1483 ms.
2026-12-06T21:30:12.713Z [DEBUG] [Request] GET /v4/loadtracks?identifier=ytsearch:never gonna give you up 200 in 1483.9 ms from 127.0.0.1
```

Debug lines show only when `logging.level` is `debug` and the category is on in `logging.debug`. Set `debug.all` to `true` to turn on every category. A category set to `false` stays off.

| Category | What it logs |
| --- | --- |
| `request` | Method, path, query, status, time, client address, and the request body |
| `sources` | Source loading, the source that handles each identifier, the load result, stream resolution |
| `session` | Connections, resume, socket close, session updates, ops that the client sends |
| `player` | Player create and destroy, play, track start and end, pause, seek, volume |
| `filters` | The active filters after each change |
| `voice` | Each voice join step, ICE, the SFU answer, MID retries, connect and close |
| `relay` | Each `veiledSignal` sent, each result with its time, relayed events |
| `stats` | Each stats broadcast |
| `server` | Server debug details |

At the default `info` level, Veilink logs each `loadtracks` query with its result and time, each track start and end, sessions, and voice connects.

Warnings and errors always show at `warn` level and above. Examples: unauthorized requests, failed `loadtracks`, track failures, stuck tracks, failed voice joins, relay timeouts, 5xx responses, and the default password.

Run with every debug category:

```sh
VEILINK_LOG_DEBUG=all npm start
```

Run with some categories only:

```sh
VEILINK_LOG_DEBUG=request,voice,relay npm start
```

Write logs to `logs/veilink-YYYY-MM-DD.log` as well as the console. The file changes each day:

```sh
VEILINK_LOG_FILE=logs npm start
```

`logging.redact` is `true` by default. Veilink masks bot tokens, `Bearer` values, and the `token`, `password`, `authorization` and `secret` fields in request bodies.

## Layout

| Path | Purpose |
| --- | --- |
| `src/index.js` | `VeilinkServer`: start, stop, stats broadcast |
| `src/bootstrap/` | Config loading and graceful shutdown |
| `src/api/` | One file for each route, loaded by file name |
| `src/server/` | HTTP server, WebSocket upgrade checks, session attach and resume |
| `src/managers/` | Sessions, players, sources, stats |
| `src/playback/` | Player, voice update, PCM decode, 20 ms pacer, pipeline, PATCH logic |
| `src/playback/filters/` | One file for each filter, plus DSP helpers |
| `src/playback/processing/` | Filter chain, PCM helpers, stereo FIFO |
| `src/sources/` | One plugin file for each source |
| `src/voice/` | Veiled voice connection, relay signaling, RTP, ICE servers |
| `src/utils/` | Logger, log file, redaction, track codec, HTTP and process helpers |
| `client/veilinkRelay.js` | Bot-side relay |
| `test/` | `node:test` suites |

## What Veilink reuses from the bot example

| Bot file | Veilink file | What changed |
| --- | --- | --- |
| `VoiceSession.js` | `src/voice/veiledVoiceConnection.js` | Same join, produce and RTP steps. Socket.IO goes through relay signaling. No remote-audio receive. Playback moved to the player |
| `audioSource.js` | `src/playback/pacer.js`, `src/playback/pcmStream.js` | Same start buffer, backpressure and start-time clock. ffmpeg now outputs PCM so filters can run. The first-frame gap is fixed (see below) |
| `iceServers.js` | `src/voice/iceServers.js` | Copied, comments removed |
| `voiceWait.js` | `src/voice/voiceWait.js` | `waitForObservableState` copied |
| `resolveTrack.js` | `src/sources/spotify.js` | Same Spotify page parsing |
| `oggOpus.js` | not used | Veilink encodes Opus in-process from PCM, so it has no Ogg stream to split |

The bot's `audioSource.js` schedules the second packet 40 ms after the first, then keeps 20 ms. A fake-clock test in Veilink caught this. `src/playback/pacer.js` schedules every packet at `start + n × 20 ms`.

## Limits

- One Veilink player sends one audio track. Veilink does not receive or record audio from the lane.
- Seek restarts ffmpeg at the new position. Live streams cannot seek.
- YouTube stream URLs expire. Veilink resolves the URL when a track starts and again on each seek.
- Every packet goes through the JavaScript Opus encoder, even without filters. NodeLink can pass Opus through without decoding. Veilink cannot yet.
- No route planner, lyrics, SponsorBlock, mixer, metrics, cluster workers or Bun server.

## License

Veilink is released under the [MIT License](LICENSE).
