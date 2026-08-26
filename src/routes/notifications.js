import { pool } from '../db/pool.js';

export async function notificationsRoutes(fastify) {
  // POST /devices/register - Register push token
  fastify.post('/devices/register', async (request, reply) => {
    const body = request.body || {};
    const token = body.token;
    const platform = body.platform;

    if (!token || !platform) {
      return reply.code(400).send({ error: 'Token and platform required' });
    }

    try {
      await pool.query(
        `INSERT INTO devices (token, platform) VALUES ($1, $2)
         ON CONFLICT (token) DO UPDATE SET platform = EXCLUDED.platform, active = TRUE, updated_at = NOW()`,
        [token, platform]
      );
      return { success: true };
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({ error: 'Failed to register device' });
    }
  });

  // GET /notifications - Get notification history (admin)
  fastify.get('/notifications', async (request, reply) => {
    const page = parseInt(request.query.page || 1);
    const limit = parseInt(request.query.limit || 20);
    const offset = (page - 1) * limit;

    try {
      const { rows } = await pool.query(
        `SELECT n.*, a.title_en, a.title_te, d.token
         FROM notifications n
         LEFT JOIN articles a ON n.article_id = a.id
         LEFT JOIN devices d ON n.device_id = d.id
         ORDER BY n.sent_at DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset]
      );
      return rows;
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({ error: 'Failed to fetch notifications' });
    }
  });
}
