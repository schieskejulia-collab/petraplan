import { createControlledOrderReader } from './controlledOrderRead.js';
import { syntheticOrderProfileV2 } from '#bridge/profiles.mjs';

type AuthContext = { user: { id: string }; role: { active?: boolean; can_review?: boolean } };
type Authenticate = (req: any, res: any) => Promise<AuthContext | null | undefined>;
type Environment = Record<string, string | undefined>;
type Factory = typeof createControlledOrderReader;

/** Disabled unless server configuration opts into the single-project test path. */
export function createOrderReadHandler(authenticate: Authenticate,
  environment: () => Environment = () => process.env,
  factory: Factory = createControlledOrderReader) {
  return async function handle(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
    const env = environment();
    if (env.PETRAPLAN_ORDER_READ_TESTS !== '1') return res.status(404).json({ error: 'Test reader unavailable' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
      || Object.keys(req.body).length !== 1 || typeof req.body.sourceId !== 'string')
      return res.status(400).json({ error: 'Only a registered sourceId is accepted' });
    try {
      const context = await authenticate(req, res);
      if (!context) return;
      if (context.role.active === false || context.role.can_review !== true)
        return res.status(403).json({ error: 'Review permission required' });
      let sources: unknown;
      try { sources = JSON.parse(env.PETRAPLAN_ORDER_TEST_SOURCES ?? 'null'); }
      catch { return res.status(503).json({ error: 'Test source configuration unavailable' }); }
      if (!Array.isArray(sources)) return res.status(503).json({ error: 'Test source configuration unavailable' });
      const reader = factory({
        profiles: [syntheticOrderProfileV2], sources,
        credential: name => env[name],
        authorize: async actor => {
          // Recheck the live role without letting an intermediate denial write the response twice.
          const sink = { status: (_code: number) => sink, json: (_body: unknown) => undefined,
            setHeader: (_key: string, _value: string) => undefined };
          const current = await authenticate(req, sink);
          return Boolean(current && current.user.id === actor && current.role.active !== false && current.role.can_review === true);
        },
      });
      const report = await reader.run(req.body, context.user.id);
      if (report.failure?.code === 'READ_NOT_AUTHORIZED')
        return res.status(403).json({ error: 'Source read permission unavailable' });
      return res.status(report.state === 'blocked' ? 409 : 200).json(report);
    } catch {
      return res.status(503).json({ error: 'Controlled test read unavailable' });
    }
  };
}
