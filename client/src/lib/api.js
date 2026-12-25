const API_BASE = '/api';

async function request(path, { method = 'GET', body, token, headers = {} } = {}) {
  const finalHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data.code || 'API_ERROR';
    err.details = data.details || null;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request('/health'),

  // Auth
  guestSession: (name = '', email = '') =>
    request('/auth/guest', { method: 'POST', body: { name, email } }),
  register: (payload) =>
    request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) =>
    request('/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/auth/me', { token }),

  // Shows & Seats
  listShows: () => request('/shows'),
  getSeatMap: (showId, token) => request(`/shows/${showId}/seats`, { token }),
  bestSeats: (showId, count = 2, tier = '') => {
    const q = new URLSearchParams({ count: String(count) });
    if (tier) q.set('tier', tier);
    return request(`/shows/${showId}/best-seats?${q.toString()}`);
  },

  // Booking
  createHold: (showId, seatIds, token, durationSeconds = undefined) =>
    request(`/shows/${showId}/holds`, {
      method: 'POST',
      token,
      body: durationSeconds ? { seatIds, durationSeconds } : { seatIds },
    }),
  releaseHold: (holdId, token) =>
    request(`/holds/${holdId}`, { method: 'DELETE', token }),
  payHold: (holdId, payload, token, idempotencyKey) =>
    request(`/holds/${holdId}/pay`, {
      method: 'POST',
      token,
      body: payload,
      headers: { 'Idempotency-Key': idempotencyKey },
    }),

  // User data
  myHolds: (token) => request('/me/holds', { token }),
  myOrders: (token) => request('/me/orders', { token }),

  // Lab & Integrity
  getIntegrity: (showId = '') =>
    request(`/integrity${showId ? `?showId=${encodeURIComponent(showId)}` : ''}`),
  runStressTest: (payload) =>
    request('/lab/stress-test', { method: 'POST', body: payload }),
};
