import Fastify from 'fastify';
import cors from '@fastify/cors';
import dotenv from 'dotenv';

import { articlesRoutes } from './routes/articles.js';
import { sourcesRoutes } from './routes/sources.js';
import { notificationsRoutes } from './routes/notifications.js';
import { startScheduler, stopScheduler } from './jobs/scheduler.js';
import { pool } from './db/pool.js';

dotenv.config();

const fastify = Fastify({ logger: true });

// CORS for mobile app
await fastify.register(cors, {
  origin: true, // Allow all in dev; restrict in prod
  credentials: true
});

// Health check
fastify.get('/health', async () => ({ status: 'ok', timestamp: new Date().toISOString() }));

// API routes
await fastify.register(articlesRoutes, { prefix: '/api' });
await fastify.register(sourcesRoutes, { prefix: '/api' });
await fastify.register(notificationsRoutes, { prefix: '/api' });

// Start server
const PORT = process.env.PORT || 4000;

async function start() {
  try {
    // Test DB connection
    await pool.query('SELECT 1');
    console.log('Database connected');

    // Start scheduler
    startScheduler();

    await fastify.listen({ port: PORT, host: '0.0.0.0' });
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('Shutting down...');
  stopScheduler();
  await fastify.close();
  await pool.end();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  console.log('Shutting down...');
  stopScheduler();
  await fastify.close();
  await pool.end();
  process.exit(0);
});

start();