import { createControlledOrderReader, OrderReadFailure } from './controlledOrderRead.js';
import { createOrderCheckpointStore } from './orderCheckpointStore.js';
import { syntheticOrderProfileV2 } from '#bridge/profiles.mjs';

type AuthContext = { user: { id: string }; role: { active?: boolean; can_review?: boolean } };
type Authenticate = (req: any, res: any) => Promise<AuthContext | null | undefined>;
type Environment = Record<string, string | undefined>;
type Factory = typeof createControlledOrderReader;

function configuredReader(authenticate: Authenticate, req: any, env: Environment, factory: Factory, readEnvironment: () => Environment) {
  const sources: unknown = JSON.parse(env.PETRAPLAN_ORDER_TEST_SOURCES ?? 'null');
  if (!Array.isArray(sources)) throw Error('SOURCE_CONFIGURATION_UNAVAILABLE');
  return factory({ profiles: [syntheticOrderProfileV2], sources,
    credential: name => env[name],
    ...(env.PETRAPLAN_ORDER_CHECKPOINT_ROOT !== undefined
      ? { checkpointStore: createOrderCheckpointStore(env.PETRAPLAN_ORDER_CHECKPOINT_ROOT) } : {}),
    authorize: async (actor, sourceId) => {
      const sink = { status: (_code: number) => sink, json: (_body: unknown) => undefined,
        setHeader: (_key: string, _value: string) => undefined };
      const current = await authenticate(req, sink);
      if (!current || current.user.id !== actor || current.role.active === false || current.role.can_review !== true) return false;
      try {
        const latest = readEnvironment();
        if (latest.PETRAPLAN_ORDER_READ_TESTS !== '1' || latest.PETRAPLAN_ORDER_CHECKPOINT_ROOT !== env.PETRAPLAN_ORDER_CHECKPOINT_ROOT) return false;
        const registered: unknown = JSON.parse(latest.PETRAPLAN_ORDER_TEST_SOURCES ?? 'null');
        if (!Array.isArray(registered)) return false;
        const matching = registered.filter(s => s && typeof s === 'object' && s.id === sourceId);
        const installed = sources.find(s => s && typeof s === 'object' && s.id === sourceId);
        return matching.length === 1 && Array.isArray(matching[0].allowedActors) && matching[0].allowedActors.includes(actor)
          && JSON.stringify(matching[0]) === JSON.stringify(installed);
      } catch { return false; }
    },
  });
}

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
      const reader = configuredReader(authenticate, req, env, factory, environment);
      const report = await reader.run(req.body, context.user.id);
      if (report.failure?.code === 'READ_NOT_AUTHORIZED')
        return res.status(403).json({ error: 'Source read permission unavailable' });
      return res.status(report.state === 'blocked' ? 409 : 200).json(report);
    } catch {
      return res.status(503).json({ error: 'Controlled test read unavailable' });
    }
  };
}

/** Lists scoped operation IDs or recovers one metadata trace. Never accepts a storage path. */
export function createOrderRecoveryHandler(authenticate: Authenticate,
  environment: () => Environment = () => process.env,
  factory: Factory = createControlledOrderReader) {
  return async function handle(req: any, res: any) {
    res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
    const env = environment();
    if (env.PETRAPLAN_ORDER_READ_TESTS !== '1' || env.PETRAPLAN_ORDER_CHECKPOINT_ROOT === undefined)
      return res.status(404).json({ error: 'Checkpoint recovery unavailable' });
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)
      || Object.keys(req.body).some(k => !['sourceId', 'operationId'].includes(k)) || typeof req.body.sourceId !== 'string'
      || (Object.hasOwn(req.body, 'operationId') && typeof req.body.operationId !== 'string'))
      return res.status(400).json({ error: 'Only sourceId and optional operationId are accepted' });
    try {
      const context = await authenticate(req, res); if (!context) return;
      if (context.role.active === false || context.role.can_review !== true)
        return res.status(403).json({ error: 'Review permission required' });
      const reader = configuredReader(authenticate, req, env, factory, environment);
      const result = Object.hasOwn(req.body, 'operationId')
        ? await reader.recover(req.body, context.user.id) : await reader.listCheckpoints(req.body, context.user.id);
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof OrderReadFailure) {
        if (error.code === 'READ_NOT_AUTHORIZED') return res.status(403).json({ error: 'Source read permission unavailable' });
        if (error.code === 'INVALID_RECOVERY_REQUEST') return res.status(400).json({ error: 'Invalid recovery request' });
        if (error.code === 'CHECKPOINT_RECOVERY_UNAVAILABLE') return res.status(404).json({ error: 'Checkpoint recovery unavailable' });
      }
      if (['ENOENT', 'CHECKPOINT_SCOPE_NOT_FOUND'].includes((error as NodeJS.ErrnoException).code ?? '')) return res.status(404).json({ error: 'Checkpoint unavailable' });
      return res.status(503).json({ error: 'Checkpoint recovery unavailable' });
    }
  };
}
