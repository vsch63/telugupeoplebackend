import { pool } from '../db/pool.js';

export async function sourcesRoutes(fastify) {
  // GET /sources — active news sources
  fastify.get('/sources', async (request, reply) => {
    try {
      const { rows } = await pool.query(
        `SELECT id, name, type, base_url, lang, region
         FROM sources
         WHERE active = TRUE
         ORDER BY name`
      );
      return rows;
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({ error: 'Failed to fetch sources' });
    }
  });
}
