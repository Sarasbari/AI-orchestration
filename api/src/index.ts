import dotenv from 'dotenv';
import path from 'path';
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { logger } from './utils/logger';
import { errorHandler } from './middleware/error.middleware';
import { authRouter } from './routes/auth.routes';
import { workflowRouter } from './routes/workflow.routes';
import { runRouter } from './routes/run.routes';
import { toolRouter } from './routes/tool.routes';
import { webhookManagementRouter, publicWebhookRouter } from './routes/webhook.routes';
import { providerRouter } from './routes/provider.routes';
import { initSocketServer } from './socket/socket.service';
import { initDatabase, query } from './models/db';
import { closeDatabasePool } from './models/db';
import { flushExecutionJobs, onNodeFailed } from './services/execution.service';
import { checkQueueConnection, installQueueFailureHandler } from './services/queue.service';

const app = express();
const server = http.createServer(app);

// ==========================================
// Socket.IO Setup
// ==========================================
const io = new SocketIOServer(server, {
  cors: {
    origin: process.env.FRONTEND_URL || 'http://localhost:5173',
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

initSocketServer(io);

// Make io accessible in routes via app.locals
app.locals.io = io;

// ==========================================
// Middleware
// ==========================================
app.use(helmet());
app.use(cors({
  origin: process.env.FRONTEND_URL || 'http://localhost:5173',
  credentials: true,
}));
app.use(morgan('combined', { stream: { write: (msg) => logger.info(msg.trim()) } }));
app.use(express.json({ limit: '10mb' }));

// ==========================================
// Root Route
// ==========================================
app.get('/', (_req, res) => {
  res.json({
    name: 'AI Agent Orchestration API',
    version: '1.0.0',
    health: '/api/health',
    docs: '/api',
  });
});

// ==========================================
// Health Check
// ==========================================
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

app.get('/api/ready', async (_req, res) => {
  try {
    await query('SELECT 1');
    await checkQueueConnection();
    res.json({ status: 'ready' });
  } catch {
    res.status(503).json({ status: 'unavailable' });
  }
});

// ==========================================
// Routes
// ==========================================
app.use('/api/auth', authRouter);
app.use('/api/workflows', workflowRouter);
app.use('/api', runRouter);
app.use('/api', toolRouter);
app.use('/api', webhookManagementRouter);
app.use('/api', publicWebhookRouter);
app.use('/api/providers', providerRouter);

// ==========================================
// Error Handler (must be last)
// ==========================================
app.use(errorHandler);

// ==========================================
// Start Server
// ==========================================
const PORT = parseInt(process.env.PORT || '3000', 10);

async function start() {
  try {
    if (process.env.NODE_ENV === 'production') {
      const required = ['DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'INTERNAL_API_SECRET', 'ENCRYPTION_KEY', 'FRONTEND_URL'];
      const missing = required.filter(name => !process.env[name]);
      if (missing.length) throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
    }
    await initDatabase();
    installQueueFailureHandler(onNodeFailed);
    await flushExecutionJobs();
    logger.info('Database connected');

    server.listen(PORT, () => {
      logger.info(`Orchestrator API running on port ${PORT}`);
      logger.info(`Socket.IO ready`);
    });
  } catch (err) {
    logger.error('Failed to start server', err);
    process.exit(1);
  }
}

async function shutdown(signal: string) {
  logger.info(`Received ${signal}; stopping API server`);
  server.close(async () => {
    await closeDatabasePool();
    process.exit(0);
  });
}

if (process.env.NODE_ENV !== 'test') {
  start();
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.once('SIGINT', () => { void shutdown('SIGINT'); });
}

export { app, io };
