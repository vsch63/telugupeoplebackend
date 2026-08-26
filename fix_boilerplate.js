import { pool } from './src/db/pool.js';

async function fix() {
  const result = await pool.query(`
    UPDATE articles
    SET title_en = NULL, summary_en = NULL, body_en = NULL, language = 'telugu'
    WHERE source_id = (SELECT id FROM sources WHERE name LIKE '%TeluguPeople%')
    AND (title_en ILIKE '%telugupeople%' OR summary_en ILIKE '%telugupeople%' OR body_en ILIKE '%telugupeople%')
  `);
  console.log('Updated rows:', result.rowCount);
  pool.end();
}

fix().catch(err => { console.error(err); pool.end(); });