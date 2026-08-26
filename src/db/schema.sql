-- Telugu People — PostgreSQL schema
-- Run with: psql $DATABASE_URL -f src/db/schema.sql

-- UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Sources table
CREATE TABLE IF NOT EXISTS sources (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('rss', 'scrape')),
  base_url TEXT NOT NULL,
  lang TEXT NOT NULL CHECK (lang IN ('telugu', 'english', 'both')),
  region TEXT NOT NULL CHECK (region IN ('ap', 'tg', 'national', 'international', 'general')),
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Categories table
CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug TEXT NOT NULL UNIQUE,
  label_en TEXT NOT NULL,
  label_te TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Articles table
CREATE TABLE IF NOT EXISTS articles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  category_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  title_en TEXT,
  title_te TEXT,
  summary_en TEXT,
  summary_te TEXT,
  body_en TEXT,
  body_te TEXT,
  image_url TEXT,
  source_url TEXT NOT NULL,
  region TEXT NOT NULL CHECK (region IN ('ap', 'tg', 'national', 'international', 'general')),
  language TEXT NOT NULL CHECK (language IN ('telugu', 'english', 'both')),
  published_at TIMESTAMPTZ,
  scraped_at TIMESTAMPTZ DEFAULT NOW(),
  content_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (content_hash, source_id)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_articles_region ON articles(region);
CREATE INDEX IF NOT EXISTS idx_articles_language ON articles(language);
CREATE INDEX IF NOT EXISTS idx_articles_published_at ON articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source_id ON articles(source_id);
CREATE INDEX IF NOT EXISTS idx_articles_content_hash ON articles(content_hash);

-- Bookmarks (server-side sync — optional)
CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL,
  article_id UUID NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, article_id)
);

-- Devices for push notifications
CREATE TABLE IF NOT EXISTS devices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  token TEXT NOT NULL UNIQUE,
  platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
  user_id TEXT,
  active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notifications sent log
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  article_id UUID REFERENCES articles(id) ON DELETE SET NULL,
  device_id UUID REFERENCES devices(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  sent_at TIMESTAMPTZ DEFAULT NOW(),
  status TEXT NOT NULL CHECK (status IN ('sent', 'failed', 'pending')),
  error TEXT
);

-- Seed sources
INSERT INTO sources (name, type, base_url, lang, region) VALUES
  ('OneIndia Telugu — General', 'rss', 'https://telugu.oneindia.com/rss/feeds/oneindia-telugu-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — News', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-news-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Sports', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-sports-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Entertainment', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-entertainment-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Technology', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-science-technology-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Health', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-health-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — NRI', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-nri-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Cinema', 'rss', 'https://telugu.oneindia.com/rss/feeds/cinema-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Education/Jobs', 'rss', 'https://telugu.oneindia.com/rss/feeds/education-jobs-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — Astrology', 'rss', 'https://telugu.oneindia.com/rss/feeds/telugu-jyotishyam-fb.xml', 'telugu', 'general'),
  ('OneIndia Telugu — AI', 'rss', 'https://telugu.oneindia.com/rss/feeds/artificial-intelligence-fb.xml', 'telugu', 'general'),
  ('TeluguPeople.com — Scrape', 'scrape', 'https://telugupeople.com', 'both', 'general')
ON CONFLICT (name) DO NOTHING;

-- Seed categories
INSERT INTO categories (slug, label_en, label_te) VALUES
  ('ap', 'Andhra Pradesh', 'ఆంధ్రప్రదేశ్'),
  ('tg', 'Telangana', 'తెలంగాణ'),
  ('national', 'National', 'జాతీయ'),
  ('international', 'International', 'అంతర్జాతీయ'),
  ('business', 'Business', 'వ్యాపారం'),
  ('sports', 'Sports', 'క్రీడలు'),
  ('entertainment', 'Entertainment', 'వినోదం'),
  ('technology', 'Technology', 'టెక్నాలజీ'),
  ('health', 'Health', 'ఆరోగ్యం'),
  ('spiritual', 'Spiritual', 'అధ్యాత్మికం')
ON CONFLICT (slug) DO NOTHING;