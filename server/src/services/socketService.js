let ioInstance = null;

export function setSocketIO(io) {
  ioInstance = io;
}

export function getSocketIO() {
  return ioInstance;
}

export function emitSeatsUpdated(showId, payload) {
  if (!ioInstance || !showId) return;
  ioInstance.to(`show:${showId.toString()}`).emit('seats:updated', {
    showId: showId.toString(),
    serverTime: new Date().toISOString(),
    ...payload,
  });
}

export function emitShowStats(showId, stats) {
  if (!ioInstance || !showId) return;
  ioInstance.to(`show:${showId.toString()}`).emit('show:stats', {
    showId: showId.toString(),
    serverTime: new Date().toISOString(),
    ...stats,
  });
}
