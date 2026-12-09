const asList = (value, key) => (Array.isArray(value) ? value : value?.[key] ?? []);

export function createVeiledApi({ base, token }) {
  async function request(path, { method = 'GET', body } = {}) {
    const headers = { Authorization: `Bot ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error || `HTTP ${response.status} on ${path}`);
    return data;
  }

  return {
    gateway: () => request('/bots/gateway'),
    profile: () => request('/bots/@me'),
    lane: async (laneId) => {
      const response = await request(`/lanes/${laneId}`);
      return response?.lane ?? response;
    },
    roomLanes: async (roomId) => asList(await request(`/rooms/${roomId}/lanes`), 'lanes'),
    voiceStates: (laneId) => request(`/lanes/${laneId}/voice-states`),
    say: (laneId, content, replyToId) => request(`/lanes/${laneId}/messages`, { method: 'POST', body: { content, replyToId } }),
  };
}
