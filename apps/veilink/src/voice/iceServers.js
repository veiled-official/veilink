const ICE_SCHEMES = /^(?:stun|stuns|turn|turns):/i;

export function normalizeIceServers(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.iceServers) || value.iceServers.length === 0) {
    throw new Error('Veiled returned no ICE servers for this voice lane.');
  }

  return value.iceServers.map((server, index) => {
    if (!server || typeof server !== 'object' || Array.isArray(server)) {
      throw new Error(`Veiled returned a malformed ICE server at index ${index}.`);
    }
    const urls = typeof server.urls === 'string' ? [server.urls] : server.urls;
    if (!Array.isArray(urls) || urls.length === 0 || urls.some((url) => typeof url !== 'string' || !url.trim() || !ICE_SCHEMES.test(url.trim()))) {
      throw new Error(`Veiled returned invalid ICE URLs at index ${index}.`);
    }

    const hasUsername = server.username !== undefined;
    const hasCredential = server.credential !== undefined;
    if (hasUsername !== hasCredential || (hasUsername && (typeof server.username !== 'string' || !server.username || typeof server.credential !== 'string' || !server.credential))) {
      throw new Error(`Veiled returned incomplete ICE credentials at index ${index}.`);
    }
    if (urls.some((url) => /^(?:turn|turns):/i.test(url.trim())) && !hasUsername) {
      throw new Error(`Veiled returned a TURN server without credentials at index ${index}.`);
    }

    return {
      urls: urls.map((url) => url.trim()),
      ...(hasUsername ? { username: server.username, credential: server.credential } : {}),
    };
  });
}

export async function fetchVeiledIceServers({ api, token, laneId, fetcher = fetch }) {
  if (typeof api !== 'string' || !api.trim()) throw new TypeError('A Veiled API base URL is required for voice ICE configuration.');
  if (typeof token !== 'string' || !token.trim()) throw new TypeError('A bot token is required for voice ICE configuration.');
  if (typeof laneId !== 'string' || !laneId.trim()) throw new TypeError('A voice lane ID is required for ICE configuration.');

  const base = api.replace(/\/+$/, '');
  const response = await fetcher(`${base}/voice/ice-servers?laneId=${encodeURIComponent(laneId)}`, {
    method: 'GET',
    headers: { Authorization: `Bot ${token}` },
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = payload && typeof payload.error === 'string' ? payload.error : `HTTP ${response.status}`;
    throw new Error(`Could not fetch Veiled voice ICE configuration: ${detail}.`);
  }
  return normalizeIceServers(payload);
}
