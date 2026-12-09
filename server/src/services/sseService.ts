import type { Response } from 'express';

const clientsByUser = new Map<number, Set<Response>>();
let heartbeatTimer: NodeJS.Timeout | null = null;

function ensureHeartbeat(): void {
  if (heartbeatTimer) return;
  heartbeatTimer = setInterval(() => {
    for (const responses of clientsByUser.values()) {
      for (const res of responses) {
        try {
          res.write(': heartbeat\n\n');
        } catch {
          // ignore broken pipe; close handler cleans up
        }
      }
    }
  }, 25_000);
  heartbeatTimer.unref();
}

export function addSseClient(userId: number, res: Response): () => void {
  ensureHeartbeat();

  let set = clientsByUser.get(userId);
  if (!set) {
    set = new Set();
    clientsByUser.set(userId, set);
  }
  set.add(res);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId, time: new Date().toISOString() })}\n\n`);

  return () => {
    const userSet = clientsByUser.get(userId);
    if (userSet) {
      userSet.delete(res);
      if (userSet.size === 0) {
        clientsByUser.delete(userId);
      }
    }
  };
}

export function sendSseToUser(userId: number, event: string, data: unknown): void {
  const set = clientsByUser.get(userId);
  if (!set || set.size === 0) return;

  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {
      // ignore
    }
  }
}

export function broadcastSse(event: string, data: unknown): void {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const set of clientsByUser.values()) {
    for (const res of set) {
      try {
        res.write(payload);
      } catch {
        // ignore
      }
    }
  }
}

export function getConnectedSseCount(): number {
  let count = 0;
  for (const set of clientsByUser.values()) {
    count += set.size;
  }
  return count;
}
