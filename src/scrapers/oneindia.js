import Parser from 'rss-parser';
import axios from 'axios';
import { pool } from '../db/pool.js';
import { normalizeArticle, upsertArticle } from './normalize.js';

const parser = new Parser({
  customFields: {
    item: ['content:encoded', 'media:content', 'media:thumbnail', 'enclosure']
  }
});

const ONEINDIA_FEEDS = [
  { name: 'OneIndia Telugu — General', url: 'https://telugu.oneindia.com/rss/feeds/oneindia-telugu-fb.xml', category: 'general' },
  { name: 'OneIndia Telugu — News', url: 'https://telugu.oneindia.com/rss/feeds/telugu-news-fb.xml', category: 'general' },
  { name: 'OneIndia Telugu — Sports', url: 'https://telugu.oneindia.com/rss/feeds/telugu-sports-fb.xml', category: 'sports' },
  { name: 'OneIndia Telugu — Entertainment', url: 'https://telugu.oneindia.com/rss/feeds/telugu-entertainment-fb.xml', category: 'entertainment' },
  { name: 'OneIndia Telugu — Technology', url: 'https://telugu.oneindia.com/rss/feeds/telugu-science-technology-fb.xml', category: 'technology' },
  { name: 'OneIndia Telugu — Health', url: 'https://telugu.oneindia.com/rss/feeds/telugu-health-fb.xml', category: 'health' },
  { name: 'OneIndia Telugu — NRI', url: 'https://telugu.oneindia.com/rss/feeds/telugu-nri-fb.xml', category: 'general' },
  { name: 'OneIndia Telugu — Cinema', url: 'https://telugu.oneindia.com/rss/feeds/cinema-fb.xml', category: 'entertainment' },
  { name: 'OneIndia Telugu — Education/Jobs', url: 'https://telugu.oneindia.com/rss/feeds/education-jobs-fb.xml', category: 'general' },
  { name: 'OneIndia Telugu — Astrology', url: 'https://telugu.oneindia.com/rss/feeds/telugu-jyotishyam-fb.xml', category: 'spiritual' },
  { name: 'OneIndia Telugu — AI', url: 'https://telugu.oneindia.com/rss/feeds/artificial-intelligence-fb.xml', category: 'technology' },
];

// Map RSS feed categories to proper category slugs
const CATEGORY_MAP = {
  'general': 'general',
  'sports': 'sports',
  'entertainment': 'entertainment',
  'technology': 'technology',
  'health': 'health',
  'spiritual': 'spiritual',
};

async function fetchSourceId(sourceName) {
  const { rows } = await pool.query('SELECT id FROM sources WHERE name = $1', [sourceName]);
  return rows[0]?.id;
}

async function fetchCategoryId(slug) {
  const { rows } = await pool.query('SELECT id FROM categories WHERE slug = $1', [slug]);
  return rows[0]?.id;
}

export async function scrapeOneIndia() {
  console.log('Starting OneIndia Telugu RSS scrape...');
  let totalNew = 0;
  let totalUpdated = 0;

  for (const feed of ONEINDIA_FEEDS) {
    try {
      console.log(`Fetching: ${feed.name}`);
      const sourceId = await fetchSourceId(feed.name);
      if (!sourceId) {
        console.warn(`Source not found: ${feed.name}`);
        continue;
      }

      const categorySlug = CATEGORY_MAP[feed.category] || 'general';
      const categoryId = await fetchCategoryId(categorySlug);

      // Add delay between feeds
      await new Promise(r => setTimeout(r, 1000));

      const response = await axios.get(feed.url, {
        timeout: 15000,
        headers: { 'User-Agent': process.env.SCRAPER_USER_AGENT || 'TeluguPeopleNewsBot/1.0' }
      });

      const feedData = await parser.parseString(response.data);

      for (const item of feedData.items) {
        // Extract image
        let imageUrl = null;
        if (item['media:content']?.[0]?.['$']?.url) imageUrl = item['media:content'][0]['$'].url;
        else if (item['media:thumbnail']?.[0]?.['$']?.url) imageUrl = item['media:thumbnail'][0]['$'].url;
        else if (item.enclosure?.url) imageUrl = item.enclosure.url;
        else if (item['content:encoded']) {
          const imgMatch = item['content:encoded'].match(/<img[^>]+src=["']([^"']+)["']/);
          if (imgMatch) imageUrl = imgMatch[1];
        }

        const raw = {
          title: item.title,
          link: item.link,
          summary: item.contentSnippet || item['content:encoded'],
          body: item['content:encoded'],
          pubDate: item.pubDate || item.isoDate,
          image_url: imageUrl,
          category_id: categoryId
        };

        const normalized = normalizeArticle(raw, { id: sourceId, name: feed.name });
        const articleId = await upsertArticle(pool, normalized);
        if (articleId) totalNew++;
      }

      console.log(`Completed: ${feed.name}`);
    } catch (err) {
      console.error(`Error scraping ${feed.name}:`, err.message);
    }
  }

  console.log(`OneIndia scrape complete. New/updated articles: ${totalNew}`);
  return { new: totalNew, updated: totalUpdated };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  scrapeOneIndia()
    .then(() => pool.end())
    .catch(err => { console.error(err); pool.end(); });
}