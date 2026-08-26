import cron from 'node-cron';
import { scrapeOneIndia } from '../scrapers/oneindia.js';
import { scrapeTeluguPeople } from '../scrapers/telugupeople.js';

let isOneIndiaRunning = false;
let isTeluguPeopleRunning = false;

// Environment variables to enable/disable scrapers
const ENABLE_ONEINDIA = process.env.ENABLE_ONEINDIA_SCRAPER !== 'false'; // Default: true
const ENABLE_TELUGUPEOPLE = process.env.ENABLE_TELUGUPEOPLE_SCRAPER !== 'false'; // Default: true

export function startScheduler() {
  console.log('Starting news aggregation scheduler...');
  console.log(`  OneIndia scraper: ${ENABLE_ONEINDIA ? 'ENABLED' : 'DISABLED'}`);
  console.log(`  TeluguPeople scraper: ${ENABLE_TELUGUPEOPLE ? 'ENABLED' : 'DISABLED'}`);

  // OneIndia RSS - every 30 minutes
  if (ENABLE_ONEINDIA) {
    cron.schedule('*/30 * * * *', async () => {
      if (isOneIndiaRunning) {
        console.log('OneIndia scrape already running, skipping...');
        return;
      }
      isOneIndiaRunning = true;
      try {
        console.log('[Scheduler] Running OneIndia RSS scrape');
        await scrapeOneIndia();
      } catch (err) {
        console.error('[Scheduler] OneIndia scrape error:', err);
      } finally {
        isOneIndiaRunning = false;
      }
    });
  }

  // TeluguPeople.com - every 2 hours (more polite)
  if (ENABLE_TELUGUPEOPLE) {
    cron.schedule('0 */2 * * *', async () => {
      if (isTeluguPeopleRunning) {
        console.log('TeluguPeople scrape already running, skipping...');
        return;
      }
      isTeluguPeopleRunning = true;
      try {
        console.log('[Scheduler] Running TeluguPeople.com scrape');
        await scrapeTeluguPeople();
      } catch (err) {
        console.error('[Scheduler] TeluguPeople scrape error:', err);
      } finally {
        isTeluguPeopleRunning = false;
      }
    });
  }

  console.log('Scheduler started');
}

export function stopScheduler() {
  cron.getTasks().forEach(task => task.stop());
  console.log('Scheduler stopped');
}