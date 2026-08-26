import { pool } from '../db/pool.js';

export async function articlesRoutes(fastify) {
  // GET /articles — paginated, filterable
  fastify.get('/articles', async (request, reply) => {
    const {
      region = 'general',
      language,
      category,
      page = 1,
      limit = 20,
      search,
      source
    } = request.query;

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const lim = Math.min(parseInt(limit), 50);

    let where = 'WHERE 1=1';
    const params = [];
    let paramIndex = 1;

    if (region !== 'general') {
      // Include 'general' region articles as they contain Telugu content relevant to both AP and TG
      if (region === 'ap' || region === 'tg') {
        where += ` AND (a.region = $${paramIndex++} OR a.region = 'general')`;
      } else {
        where += ` AND a.region = $${paramIndex++}`;
      }
      params.push(region);
    }

    if (language) {
      // Only return articles that have content in the requested language
      // If user selects 'english', require title_en OR summary_en OR body_en to be non-null
      // If user selects 'telugu', require title_te OR summary_te OR body_te to be non-null
      // 'both' language articles should have content in both languages
      if (language === 'english') {
        where += ` AND (a.language = 'english' OR (a.language = 'both' AND (a.title_en IS NOT NULL OR a.summary_en IS NOT NULL OR a.body_en IS NOT NULL)))`;
      } else if (language === 'telugu') {
        where += ` AND (a.language = 'telugu' OR (a.language = 'both' AND (a.title_te IS NOT NULL OR a.summary_te IS NOT NULL OR a.body_te IS NOT NULL)))`;
      } else {
        where += ` AND a.language = $${paramIndex++}`;
        params.push(language);
      }
    }

    if (category) {
      where += ` AND c.slug = $${paramIndex++}`;
      params.push(category);
    }

    if (search) {
      where += ` AND (
        a.title_en ILIKE $${paramIndex} OR
        a.title_te ILIKE $${paramIndex} OR
        a.summary_en ILIKE $${paramIndex} OR
        a.summary_te ILIKE $${paramIndex}
      )`;
      params.push(`%${search}%`);
      paramIndex++;
    }

    // Source filter - e.g., 'telugupeople' for TeluguPeople.com only
    if (source) {
      where += ` AND s.name ILIKE $${paramIndex++}`;
      params.push(`%${source}%`);
    }

    params.push(lim, offset);

    const query = `
      SELECT
        a.id, a.title_en, a.title_te, a.summary_en, a.summary_te,
        a.image_url, a.source_url, a.region, a.language,
        a.published_at, a.scraped_at,
        a.content_hash,
        s.name as source_name, s.lang as source_lang,
        c.slug as category_slug, c.label_en as category_label_en, c.label_te as category_label_te
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      LEFT JOIN categories c ON a.category_id = c.id
      ${where}
      ORDER BY a.published_at DESC NULLS LAST, a.scraped_at DESC
      LIMIT $${paramIndex++} OFFSET $${paramIndex}
    `;

    const countQuery = `
      SELECT COUNT(*) FROM articles a
      JOIN sources s ON a.source_id = s.id
      LEFT JOIN categories c ON a.category_id = c.id
      ${where}
    `;

    try {
      const [dataRes, countRes] = await Promise.all([
        pool.query(query, params),
        pool.query(countQuery, params.slice(0, -2))
      ]);

      return {
        articles: dataRes.rows,
        pagination: {
          page: parseInt(page),
          limit: lim,
          total: parseInt(countRes.rows[0].count),
          totalPages: Math.ceil(parseInt(countRes.rows[0].count) / lim)
        }
      };
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({ error: 'Failed to fetch articles' });
    }
  });

  // GET /articles/:id — single article detail
  fastify.get('/articles/:id', async (request, reply) => {
    const { id } = request.params;

    const query = `
      SELECT
        a.*, s.name as source_name, s.base_url as source_base_url,
        c.slug as category_slug, c.label_en as category_label_en, c.label_te as category_label_te
      FROM articles a
      JOIN sources s ON a.source_id = s.id
      LEFT JOIN categories c ON a.category_id = c.id
      WHERE a.id = $1
    `;

    try {
      const { rows } = await pool.query(query, [id]);
      if (!rows[0]) {
        return reply.code(404).send({ error: 'Article not found' });
      }
      return rows[0];
    } catch (err) {
      fastify.log.error(err);
      return reply.code(500).send({ error: 'Failed to fetch article' });
    }
  });

  // GET /regions — list available regions
  fastify.get('/regions', async () => {
    return [
      { slug: 'ap', label_en: 'Andhra Pradesh', label_te: 'ఆంధ్రప్రదేశ్' },
      { slug: 'tg', label_en: 'Telangana', label_te: 'తెలంగాణ' },
      { slug: 'national', label_en: 'National', label_te: 'జాతీయ' },
      { slug: 'international', label_en: 'International', label_te: 'అంతర్జాతీయ' }
    ];
  });

  // GET /categories — list available categories (excluding region entries)
  fastify.get('/categories', async () => {
    const { rows } = await pool.query(
      `SELECT slug, label_en, label_te FROM categories
       WHERE slug NOT IN ('ap', 'tg', 'national', 'international')
       ORDER BY CASE WHEN slug = 'general' THEN 0 ELSE 1 END, label_en`
    );
    return rows;
  });
}