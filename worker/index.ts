import { Hono } from 'hono';
import type { WorkerEnv, AppVariables } from './env';
import { sameOriginMutationGuard, securityHeaders } from './middleware/security';
import { requireAuth } from './middleware/auth';
import { authRoutes } from './routes/auth';
import { profileRoutes } from './routes/profiles';
import { menuRoutes } from './routes/menus';
import { restaurantRoutes } from './routes/restaurants';
import { recommendationRoutes } from './routes/recommendations';
import { askRoutes } from './routes/ask';
import { diaryRoutes } from './routes/diary';
import { settingsRoutes } from './routes/settings';
import { reservationRoutes } from './routes/reservations';

const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

app.use('*', securityHeaders);
app.use('/api/*', sameOriginMutationGuard);

app.use('/api/*', async (c, next) => {
  c.set('requestId', crypto.randomUUID());
  const started = Date.now();
  await next();
  console.log(
    JSON.stringify({
      requestId: c.get('requestId'),
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - started,
    }),
  );
});

app.get('/api/health', (c) => {
  return c.json({
    ok: true,
    service: 'umami-food-companion',
    env: c.env.APP_ENV || 'development',
    providers: {
      geminiConfigured: Boolean(c.env.GEMINI_API_KEY && c.env.GEMINI_API_KEY.trim().length >= 8),
      placesConfigured: Boolean(c.env.GOOGLE_PLACES_API_KEY && c.env.GOOGLE_PLACES_API_KEY.trim().length >= 8),
    },
  });
});

// Public / semi-public auth endpoints
app.route('/api/auth', authRoutes);

// All domain routes strictly require authentication and user-scoped data ownership
app.use('/api/profiles/*', requireAuth);
app.use('/api/profiles', requireAuth);
app.use('/api/menus/*', requireAuth);
app.use('/api/menus', requireAuth);
app.use('/api/restaurants/*', requireAuth);
app.use('/api/restaurants', requireAuth);
app.use('/api/recommendations/*', requireAuth);
app.use('/api/recommendations', requireAuth);
app.use('/api/ask/*', requireAuth);
app.use('/api/ask', requireAuth);
app.use('/api/diary/*', requireAuth);
app.use('/api/diary', requireAuth);
app.use('/api/settings/*', requireAuth);
app.use('/api/settings', requireAuth);
app.use('/api/reservations/*', requireAuth);
app.use('/api/reservations', requireAuth);

app.route('/api/profiles', profileRoutes);
app.route('/api/menus', menuRoutes);
app.route('/api/restaurants', restaurantRoutes);
app.route('/api/recommendations', recommendationRoutes);
app.route('/api/ask', askRoutes);
app.route('/api/diary', diaryRoutes);
app.route('/api/settings', settingsRoutes);
app.route('/api/reservations', reservationRoutes);

app.all('/api/*', (c) => c.json({ error: 'API endpoint not found' }, 404));

app.onError((err, c) => {
  console.error(
    JSON.stringify({
      message: 'unhandled worker error',
      requestId: c.get('requestId'),
      path: c.req.path,
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  return c.json({ error: 'Internal server error', requestId: c.get('requestId') }, 500);
});

export default {
  fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext) {
    return app.fetch(request, env, ctx);
  },
} satisfies ExportedHandler<WorkerEnv>;
