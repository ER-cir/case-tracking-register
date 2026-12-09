import type { IncomingMessage, ServerResponse } from 'node:http';

// Vercel compiles this entrypoint to CommonJS while server/src is an ES module
// package, so a static `import` of app.js fails at require() time with
// ERR_REQUIRE_ESM. Load the server modules with a dynamic import() instead.
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse
): Promise<void> {
  const mod = await import('../server/src/app.js');
  await mod.ensureInitialized();
  mod.app(req as Parameters<typeof mod.app>[0], res as Parameters<typeof mod.app>[1]);
}
