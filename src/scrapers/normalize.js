import dayjs from 'dayjs';
import crypto from 'crypto';

/**
 * Normalize article data from different sources into a unified schema
 */
export function createContentHash(sourceId, url, title) {
  return crypto.createHash('sha256')
    .update(`${sourceId}:${url}:${title}`)
    .digest('hex')
    .substring(0, 32);
}

export function detectLanguage(text) {
  if (!text) return 'english';
  // Simple Telugu script detection
  const teluguRegex = /[ఀ-౿]/;
  if (teluguRegex.test(text)) return 'telugu';
  return 'english';
}

export function detectRegion(text, sourceName, sourceUrl = '') {
  if (!text && !sourceUrl) return 'general';
  const lower = (text || '').toLowerCase();
  const urlLower = (sourceUrl || '').toLowerCase();

  // Check URL first - OneIndia RSS articles have region in URL path
  if (urlLower.includes('/andhra-pradesh/') || urlLower.includes('/andhra/') || urlLower.includes('andhra-pradesh-')) {
    return 'ap';
  }
  if (urlLower.includes('/telangana/') || urlLower.includes('telangana-')) {
    return 'tg';
  }

  // AP-specific terms
  if (lower.includes('andhra') || lower.includes('amaravati') ||
      lower.includes('vijayawada') || lower.includes('visakhapatnam') ||
      lower.includes('tirupati') || lower.includes('nellore') ||
      lower.includes('guntur') || lower.includes('kakinada') ||
      lower.includes('రాజధాని') || lower.includes('ఆంధ్ర') ||
      lower.includes('అమరావతి') || lower.includes('విజయవాడ')) {
    return 'ap';
  }

  // TG-specific terms
  if (lower.includes('telangana') || lower.includes('hyderabad') ||
      lower.includes('warangal') || lower.includes('nizamabad') ||
      lower.includes('khammam') || lower.includes('karimnagar') ||
      lower.includes('తెలంగాణ') || lower.includes('హైదరాబాద్')) {
    return 'tg';
  }

  // National/International from source or content
  if (sourceName.toLowerCase().includes('national') ||
      lower.includes('india') || lower.includes('delhi') ||
      lower.includes('modi') || lower.includes('parliament') ||
      lower.includes('భారత') || lower.includes('దిల్లీ') ||
      lower.includes('మోడీ') || lower.includes('పార్లమెంట్')) {
    return 'national';
  }

  if (lower.includes('international') || lower.includes('world') ||
      lower.includes('global') || lower.includes('usa') || lower.includes('us ') ||
      lower.includes('china') || lower.includes('russia') ||
      lower.includes('తెలుగు ప్రజలు') || lower.includes('ప్రపంచ')) {
    return 'international';
  }

  return 'general';
}

// Detect boilerplate/placeholder English content from TeluguPeople
function isBoilerplateEnglish(text) {
  if (!text) return true;
  const lower = text.toLowerCase().trim();
  return (
    lower.includes('search telugupeople') ||
    lower.includes('telugupeople.com') ||
    lower.includes('all rights reserved') ||
    lower === 'search' ||
    lower.length < 20 // Too short to be real content
  );
}

export function normalizeArticle(raw, source) {
  const title = raw.title || '';
  const summary = raw.summary || '';
  const body = raw.body || '';

  // Use language hint from scraper if available, otherwise detect per field
  const languageHint = raw.languageHint;

  let titleLang, summaryLang, bodyLang;
  if (languageHint) {
    // If we know the source page language, use it for all fields
    titleLang = languageHint;
    summaryLang = languageHint;
    bodyLang = languageHint;
  } else {
    // Detect language for each field independently
    titleLang = detectLanguage(title);
    summaryLang = detectLanguage(summary);
    bodyLang = detectLanguage(body);
  }

  let titleEn = raw.title_en || (titleLang === 'english' ? title : null);
  let titleTe = raw.title_te || (titleLang === 'telugu' ? title : null);

  let summaryEn = raw.summary_en || (summaryLang === 'english' ? summary : null);
  let summaryTe = raw.summary_te || (summaryLang === 'telugu' ? summary : null);

  let bodyEn = raw.body_en || (bodyLang === 'english' ? body : null);
  let bodyTe = raw.body_te || (bodyLang === 'telugu' ? body : null);

  // Filter out boilerplate English content
  if (isBoilerplateEnglish(titleEn)) titleEn = null;
  if (isBoilerplateEnglish(summaryEn)) summaryEn = null;
  if (isBoilerplateEnglish(bodyEn)) bodyEn = null;

  // Determine primary language based on available content
  const hasTelugu = titleTe || summaryTe || bodyTe;
  const hasEnglish = titleEn || summaryEn || bodyEn;
  let language = 'english';
  if (hasTelugu && !hasEnglish) language = 'telugu';
  else if (hasTelugu && hasEnglish) language = 'both';

  const fullText = `${titleEn || ''} ${titleTe || ''} ${summaryEn || ''} ${summaryTe || ''}`;
  const region = detectRegion(fullText, source.name, raw.link || raw.url || raw.source_url);

  return {
    source_id: source.id,
    category_id: raw.category_id || null,
    title_en: titleEn,
    title_te: titleTe,
    summary_en: summaryEn,
    summary_te: summaryTe,
    body_en: bodyEn,
    body_te: bodyTe,
    image_url: raw.image_url || null,
    source_url: raw.link || raw.url || raw.source_url,
    region,
    language,
    published_at: raw.pubDate || raw.published_at || raw.date ? dayjs(raw.pubDate || raw.published_at || raw.date).toISOString() : null,
    scraped_at: dayjs().toISOString(),
    content_hash: createContentHash(source.id, raw.link || raw.url || raw.source_url, raw.title)
  };
}

export async function upsertArticle(db, article) {
  const { rows } = await db.query(
    `INSERT INTO articles (source_id, category_id, title_en, title_te, summary_en, summary_te, body_en, body_te, image_url, source_url, region, language, published_at, scraped_at, content_hash)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     ON CONFLICT (content_hash, source_id) DO UPDATE SET
       title_en = EXCLUDED.title_en,
       title_te = EXCLUDED.title_te,
       summary_en = EXCLUDED.summary_en,
       summary_te = EXCLUDED.summary_te,
       body_en = EXCLUDED.body_en,
       body_te = EXCLUDED.body_te,
       image_url = EXCLUDED.image_url,
       source_url = EXCLUDED.source_url,
       region = EXCLUDED.region,
       language = EXCLUDED.language,
       published_at = EXCLUDED.published_at,
       scraped_at = EXCLUDED.scraped_at
     RETURNING id`,
    [article.source_id, article.category_id, article.title_en, article.title_te,
     article.summary_en, article.summary_te, article.body_en, article.body_te,
     article.image_url, article.source_url, article.region, article.language,
     article.published_at, article.scraped_at, article.content_hash]
  );
  return rows[0]?.id;
}