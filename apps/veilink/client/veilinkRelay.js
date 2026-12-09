export const ALLOWED_EMITS = new Set(['voice:join-sfu', 'voice:produce', 'voice:state-change', 'voice:leave-sfu']);
const FORWARDED_EVENTS = ['voice:ice-candidate', 'voice:sfu-migrated'];

export function veiledVoicePayload({ token, laneId, apiBase, gatewayUrl, gatewaySocket, laneType = 'ROOM' }) {
  if (!gatewaySocket?.id) throw new Error('The bot gateway socket must be connected before Veilink can join voice.');
  return { token: String(token).replace(/^Bot\s+/i, ''), laneId, apiBase, gatewayUrl, sessionId: gatewaySocket.id, laneType };
}

export function attachVeilinkRelay({ veilinkSocket, gatewaySocket, ackTimeoutMs = 8000 }) {
  const send = (payload) => {
    if (veilinkSocket.readyState === 1) veilinkSocket.send(JSON.stringify(payload));
  };

  const onMessage = (raw) => {
    let message;
    try {
      message = JSON.parse(String(raw?.data ?? raw));
    } catch {
      return;
    }
    if (message?.op !== 'veiledSignal') return;
    const { guildId, requestId, event, payload, ack } = message;
    if (!ALLOWED_EMITS.has(event)) {
      if (ack) send({ op: 'veiledSignalResult', guildId, requestId, error: `The bot does not relay ${event}.` });
      return;
    }
    if (!ack) {
      gatewaySocket.emit(event, payload);
      return;
    }
    let settled = false;
    const timer = setTimeout(() => {
      settled = true;
      send({ op: 'veiledSignalResult', guildId, requestId, error: `${event} timed out on the bot gateway.` });
    }, ackTimeoutMs);
    gatewaySocket.emit(event, payload, (response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      send({ op: 'veiledSignalResult', guildId, requestId, response: response ?? {} });
    });
  };

  const forwarders = FORWARDED_EVENTS.map((event) => [event, (data) => send({ op: 'veiledSignalEvent', event, data })]);
  const onDisconnect = (reason) => send({ op: 'veiledSignalEvent', event: 'gateway:disconnect', data: reason });

  const subscribe = veilinkSocket.on ? 'on' : 'addEventListener';
  const unsubscribe = veilinkSocket.off ? 'off' : 'removeEventListener';
  veilinkSocket[subscribe]('message', onMessage);
  for (const [event, handler] of forwarders) gatewaySocket.on(event, handler);
  gatewaySocket.on('disconnect', onDisconnect);

  return function detach() {
    veilinkSocket[unsubscribe]('message', onMessage);
    for (const [event, handler] of forwarders) gatewaySocket.off(event, handler);
    gatewaySocket.off('disconnect', onDisconnect);
  };
}
