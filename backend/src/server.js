import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { pathToFileURL } from 'node:url';
import { config } from './config.js';
import { getDb } from './db.js';
import { ApiError, fail } from './http.js';
import { logSystem, requestLogger } from './logger.js';
import { openapi } from './docs/openapi.js';
import authRoutes from './routes/auth.js';
import projectRoutes from './routes/projects.js';
import fileRoutes from './routes/files.js';
import floorRoutes from './routes/floors.js';
import analysisRoutes from './routes/analyses.js';
import knowledgeRoutes from './routes/knowledge.js';
import toolRoutes from './routes/tools.js';
import specialistRoutes from './routes/specialists.js';
import orchestratorRoutes from './routes/orchestrator.js';
import planningRoutes from './routes/planning.js';
import aiRoutes from './routes/ai.js';
import adminRoutes from './routes/admin.js';
import engineeringRoutes from './routes/engineering.js';
import miscRoutes from './routes/misc.js';

export function createApp() {
  getDb();
  const app = express();

  app.disable('x-powered-by');
  // Di belakang nginx/Caddy: agar rate limit dan log memakai IP klien asli.
  app.set('trust proxy', 1);

  // CSP dinonaktifkan karena Swagger UI memakai inline script; header keamanan
  // lain tetap aktif. Frontend statis dilayani nginx dengan header sendiri.
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

  const corsOrigins = config.appOrigin === '*'
    ? null
    : config.appOrigin.split(',').map((origin) => origin.trim()).filter(Boolean);
  // Produksi default: same-origin melalui nginx, jadi CORS wildcard tidak perlu
  // dan tidak diaktifkan. Dev tetap permisif agar port 5500 bisa memanggil 4000.
  if (corsOrigins || !config.isProduction) {
    app.use(cors({
      origin: corsOrigins || true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    }));
  }

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(requestLogger());

  if (config.env !== 'test') {
    app.use('/api', rateLimit({
      windowMs: 60 * 1000,
      limit: 300,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { success: false, error: { code: 'RATE_LIMITED', message: 'Terlalu banyak permintaan' } },
    }));
    app.use('/api/auth', rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 100,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { success: false, error: { code: 'RATE_LIMITED', message: 'Terlalu banyak percobaan autentikasi' } },
    }));
  }

  app.get('/', (req, res) => res.json({
    success: true,
    data: {
      name: 'Rumah Tumbuh AI API',
      version: '1.0.0',
      docs: '/api/docs',
      health: '/api/health',
    },
    message: 'Backend aktif',
    timestamp: new Date().toISOString(),
  }));

  app.get('/api/openapi.json', (req, res) => res.json(openapi));
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  app.use('/api/auth', authRoutes);
  app.use('/api/projects', fileRoutes);
  app.use('/api/projects', floorRoutes);
  app.use('/api/projects', projectRoutes);
  app.use('/api/analyses', analysisRoutes);
  app.use('/api/knowledge', knowledgeRoutes);
  app.use('/api/tools', toolRoutes);
  app.use('/api/specialists', specialistRoutes);
  app.use('/api/orchestrator', orchestratorRoutes);
  app.use('/api/planning', planningRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/engineering', engineeringRoutes);
  app.use('/api', miscRoutes);

  app.use((req, res) => fail(res, 404, 'NOT_FOUND', `Endpoint ${req.method} ${req.path} tidak ditemukan`));

  // eslint-disable-next-line no-unused-vars
  app.use((error, req, res, next) => {
    if (error instanceof ApiError) {
      return fail(res, error.status, error.code, error.message, error.details);
    }
    // Error terklasifikasi dari antrean AI (429/503/504) dsb.
    if (error && typeof error.status === 'number' && typeof error.code === 'string') {
      return fail(res, error.status, error.code, error.message, error.details);
    }
    if (error.name === 'MulterError') {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 422;
      return fail(res, status, error.code, `Upload gagal: ${error.message}`);
    }
    if (error.name === 'ZodError') {
      return fail(res, 422, 'VALIDATION_ERROR', 'Data input tidak valid', error.issues);
    }
    console.error('[server error]', error);
    logSystem('error', 'api', `${req.method} ${req.originalUrl}: ${error.message}`, {
      userId: req.user?.id || null,
      requestId: req.requestId || null,
      meta: { name: error.name },
    });
    return fail(res, 500, 'INTERNAL_ERROR', config.env === 'production' ? 'Terjadi kesalahan internal' : error.message);
  });

  return app;
}

export function startServer(port = config.port) {
  const app = createApp();
  return app.listen(port, () => {
    console.log(`Rumah Tumbuh API berjalan di http://localhost:${port}`);
    console.log(`Swagger UI: http://localhost:${port}/api/docs`);
    console.log(`AI: ${config.ai.baseUrl} · model=${config.ai.model} · mode=${config.ai.mode}`);
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) startServer();
