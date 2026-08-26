import axios from 'axios';
import * as cheerio from 'cheerio';
import { pool } from '../db/pool.js';
import { normalizeArticle, upsertArticle } from './normalize.js';

const BASE_URL = process.env.TELUGUPEOPLE_BASE_URL || 'https://telugupeople.com';
const DELAY_MS = parseInt(process.env.SCRAPE_DELAY_MS || '3000', 10);
const CONCURRENCY = parseInt(process.env.SCRAPE_CONCURRENCY || '2', 10);

const TP_CATEGORIES = [
  // English content from Index.asp
  { slug: 'general', path: 'Index.asp', label: 'Headlines', language: 'english' },
  { slug: 'entertainment', path: 'Index.asp', label: 'Entertainment', language: 'english' },
  { slug: 'business', path: 'Index.asp', label: 'Business', language: 'english' },
  { slug: 'spiritual', path: 'Index.asp', label: 'Devotion', language: 'english' },
  { slug: 'general', path: 'Index.asp', label: 'Special Stories', language: 'english' },
  // Telugu content from Telugu.asp
  { slug: 'general', path: 'Telugu.asp', label: 'Headlines', language: 'telugu' },
  { slug: 'entertainment', path: 'Telugu.asp', label: 'Entertainment', language: 'telugu' },
  { slug: 'business', path: 'Telugu.asp', label: 'Business', language: 'telugu' },
  { slug: 'spiritual', path: 'Telugu.asp', label: 'Devotion', language: 'telugu' },
  { slug: 'general', path: 'Telugu.asp', label: 'Special Stories', language: 'telugu' },
];

async function fetchSourceId() {
  const { rows } = await pool.query("SELECT id FROM sources WHERE name = $1", ['TeluguPeople.com — Scrape']);
  return rows[0]?.id;
}

async function fetchCategoryId(slug) {
  const { rows } = await pool.query('SELECT id FROM categories WHERE slug = $1', [slug]);
  return rows[0]?.id;
}

async function fetchCategoryPage(path) {
  const url = `${BASE_URL}/${path}`;
  const response = await axios.get(url, {
    timeout: 20000,
    headers: { 'User-Agent': process.env.SCRAPER_USER_AGENT || 'TeluguPeopleNewsBot/1.0' }
  });
  return response.data;
}

function extractArticleLinks(html) {
  const $ = cheerio.load(html);
  const links = new Set();
  // Find all links to news.asp pages
  $('a[href*="news.asp"]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      // Handle relative paths like ../news/news.asp?newsID=108306
      let full;
      if (href.startsWith('http')) {
        full = href;
      } else if (href.startsWith('../')) {
        full = `${BASE_URL}/${href.replace(/^\.\.\//, '')}`;
      } else if (href.startsWith('/')) {
        full = `${BASE_URL}${href}`;
      } else {
        full = `${BASE_URL}/${href}`;
      }
      links.add(full);
    }
  });
  // Also check for relative paths that might not have news.asp but are article links
  $('a[href*="newsId="]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      let full;
      if (href.startsWith('http')) {
        full = href;
      } else if (href.startsWith('../')) {
        full = `${BASE_URL}/${href.replace(/^\.\.\//, '')}`;
      } else if (href.startsWith('/')) {
        full = `${BASE_URL}${href}`;
      } else {
        full = `${BASE_URL}/${href}`;
      }
      links.add(full);
    }
  });
  return Array.from(links);
}

function extractArticleContent(html) {
  const $ = cheerio.load(html);

  // Remove script, style, and nav elements
  $('script, style, nav, header, footer, .menu, .submenu, .logobox, .menubg, .submenunav, table[bgColor], .contentBox').remove();

  // Try to find the main content area
  // TeluguPeople uses old ASP table-based layout
  let title = '';
  let body = '';
  let imageUrl = null;
  let pubDate = null;

  // Get title from TeluguPeople's specific structure: <font class=leftpanel><h4>
  title = $('font.leftpanel h4').first().text().trim() ||
          $('font.leftpanel').first().text().trim() ||
          $('h1').first().text().trim() ||
          $('h2').first().text().trim() ||
          $('h3').first().text().trim() ||
          $('title').text().trim() || '';

  // Clean title - remove site branding
  title = title.replace(/TeluguPeople\.com/i, '').replace(/\s*\|\s*TeluguPeople\.com/i, '').trim();

  // Try multiple strategies to find article body content
  // Strategy 1: Look for TeluguPeople's specific content class
  const contentEl = $('font.content').first();
  if (contentEl.length && contentEl.text().trim().length > 50) {
    // Clone and remove unwanted elements
    const clone = contentEl.clone();
    clone.find('script, style, a, img, table, .menu, .ad, .advertisement, .fb-like, .addthis_toolbox').remove();
    body = clone.text().trim();
  }

  // Strategy 2: Look for content in table cells with class 'content' or similar
  if (!body || body.length < 100) {
    let contentSelectors = [
      'td.UnicodeContent',
      'td[class*="content"]',
      'td[class*="Content"]',
      'td[class*="story"]',
      'td[class*="article"]',
      'td[class*="body"]',
      '.content',
      '.article-body',
      '.story-body',
      'article',
      'main',
      '#content',
      '#article'
    ];

    for (const selector of contentSelectors) {
      const el = $(selector).first();
      if (el.length && el.text().trim().length > 50) {
        // Clone and remove unwanted elements
        const clone = el.clone();
        clone.find('script, style, a, img, table, .menu, .ad, .advertisement, .fb-like, .addthis_toolbox').remove();
        body = clone.text().trim();
        if (body.length > 100) break;
      }
    }
  }

  // Strategy 3: If no content found, get all meaningful paragraphs from td elements
  if (!body || body.length < 100) {
    const paragraphs = [];
    $('td').each((_, el) => {
      const $el = $(el);
      // Skip navigation, menus, ads, headers, footers
      const className = $el.attr('class') || '';
      const id = $el.attr('id') || '';
      const text = $el.text().trim();

      // Skip if it looks like navigation/menu/ad
      if (className.match(/menu|nav|ad|header|footer|logo|sidebar|banner/i)) return;
      if (id.match(/menu|nav|ad|header|footer|logo|sidebar|banner/i)) return;
      if (text.length < 30) return;
      if (text.match(/TeluguPeople|Classifieds|Login|Register|Members|Gallery|Video|Chat|Matrimonial|Astrology|Real Estate|Jobs|Yellow Pages|Directory|NRI|Copyright|All Rights Reserved/i)) return;

      paragraphs.push(text);
    });
    body = paragraphs.join('\n\n');
  }

  // Strategy 4: Fallback - get all text from main content area
  if (!body || body.length < 100) {
    const allText = $('body').text();
    // Remove common navigation/footer text
    const cleaned = allText
      .replace(/Home\s*News\s*Entertainment\s*Business.*/g, '')
      .replace(/Classifieds|Matrimonials|Real Estate|Jobs|Yellow Pages|Directory|NRI|Astrology|Gallery|Video|Chat|Login|Register|Members|Settings|Inbox|Friends|Invite|Videos|Copyright|All Rights Reserved/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    body = cleaned.substring(0, 5000); // Limit size
  }

  // Extract image - first meaningful image
  // Reject placeholders: tracking pixels (px.gif), spacers, logos, ads
  const isPlaceholderImage = (src) =>
    !src ||
    src.match(/px\.gif|spacer|TPLogo|1x1|pixel|blank|transparent|logo|icon|ad[._-]|banner|avatar/i) ||
    !/\.(jpe?g|png|webp)(\?|$)/i.test(src);

  // First try to find images in the content area
  $('font.content img').each((_, el) => {
    const src = $(el).attr('src');
    if (src && !isPlaceholderImage(src)) {
      imageUrl = src.startsWith('http') ? src : `${BASE_URL}/${src.replace(/^\//, '')}`;
      return false; // break
    }
  });

  // Then try all images
  if (!imageUrl) {
    $('img').each((_, el) => {
      const src = $(el).attr('src');
      if (src && src.startsWith('http') && !isPlaceholderImage(src)) {
        imageUrl = src;
        return false; // break
      }
    });
  }

  // If no absolute image found, try relative
  if (!imageUrl) {
    $('img').each((_, el) => {
      const src = $(el).attr('src');
      if (src && !isPlaceholderImage(src)) {
        imageUrl = src.startsWith('http') ? src : `${BASE_URL}/${src.replace(/^\//, '')}`;
        return false;
      }
    });
  }

  // Try to get publication date from the page text
  const dateMatch = $('body').text().match(/News Posted:?\s*([^<\n]+)/i);
  if (dateMatch) {
    pubDate = dateMatch[1].trim();
  } else {
    pubDate = $('time').first().attr('datetime') ||
              $('meta[property="article:published_time"]').attr('content') ||
              $('meta[name="pubdate"]').attr('content') || null;
  }

  return { title, body, imageUrl, pubDate };
}

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export async function scrapeTeluguPeople() {
  console.log('Starting TeluguPeople.com scrape...');
  const sourceId = await fetchSourceId();
  if (!sourceId) {
    console.warn('TeluguPeople source not found in DB');
    return { new: 0, updated: 0 };
  }

  let totalNew = 0;

  for (const cat of TP_CATEGORIES) {
    try {
      console.log(`Fetching category: ${cat.label} (${cat.path}) [${cat.language}]`);
      const html = await fetchCategoryPage(cat.path);
      const articleLinks = extractArticleLinks(html);
      console.log(`  Found ${articleLinks.length} article links`);

      const categoryId = await fetchCategoryId(cat.slug);

      for (let i = 0; i < articleLinks.length; i += CONCURRENCY) {
        const batch = articleLinks.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map(async (link) => {
          try {
            const articleHtml = await axios.get(link, {
              timeout: 20000,
              headers: { 'User-Agent': process.env.SCRAPER_USER_AGENT || 'TeluguPeopleNewsBot/1.0' }
            }).then(r => r.data);

            const content = extractArticleContent(articleHtml);
            if (!content.title || content.title.length < 5) return;

            const raw = {
              title: content.title,
              link: link,
              summary: content.body?.substring(0, 300),
              body: content.body,
              pubDate: content.pubDate,
              image_url: content.imageUrl,
              category_id: categoryId,
              // Pass language hint to normalizer
              languageHint: cat.language
            };

            const normalized = normalizeArticle(raw, { id: sourceId, name: 'TeluguPeople.com — Scrape' });
            const articleId = await upsertArticle(pool, normalized);
            if (articleId) totalNew++;
          } catch (err) {
            console.error(`  Error scraping ${link}:`, err.message);
          }
        }));
        await sleep(DELAY_MS);
      }

      console.log(`Completed category: ${cat.label}`);
    } catch (err) {
      console.error(`Error scraping category ${cat.label}:`, err.message);
    }
  }

  console.log(`TeluguPeople.com scrape complete. New/updated articles: ${totalNew}`);
  return { new: totalNew, updated: 0 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  scrapeTeluguPeople()
    .then(() => pool.end())
    .catch(err => { console.error(err); pool.end(); });
}