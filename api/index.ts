import type { IncomingMessage, ServerResponse } from 'node:http';
import { app, ensureInitialized } from '../server/src/app.js';

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  await ensureInitialized();
  app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
