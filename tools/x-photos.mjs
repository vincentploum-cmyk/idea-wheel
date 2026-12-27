// The photos in tweets, read off X's own embed page in Chrome (X refuses its embed data to anything but that page).
// Prints { tweetId: [photo url] }; [] for a tweet without a photo; a tweet that did not load is left out and asked again.
//   node tools/x-photos.mjs ID [ID…]      Needs playwright-core and a Chrome, as tools/gdt-browser.mjs.
import { chromium } from 'playwright-core';

const ids = process.argv.slice(2).filter((id) => /^\d{5,25}$/.test(id)).slice(0, 12);
const out = {};
if (ids.length) {
  const browser = await chromium.launch({ ...(process.env.GDT_CHROME ? { executablePath: process.env.GDT_CHROME } : { channel: 'chrome' }), headless: true });
  for (const id of ids) {
    const page = await browser.newPage();
    try {
      await page.goto(`https://platform.twitter.com/embed/Tweet.html?id=${id}`, { waitUntil: 'load', timeout: 20000 });
      await page.waitForSelector('article', { timeout: 10000 });
      await page.waitForSelector('article img[src*="pbs.twimg.com/media/"]', { state: 'attached', timeout: 3000 }).catch(() => {});
      const srcs = await page.locator('article img').evaluateAll((imgs) => imgs.map((i) => i.src));
      out[id] = [...new Set(srcs.filter((s) => s.startsWith('https://pbs.twimg.com/media/')).map((s) => { const u = new URL(s); u.searchParams.set('name', 'large'); return u.href; }))].slice(0, 4);
      console.error(`${id}: ${out[id].length} photos`);
    } catch (err) {
      console.error(`${id}: ${String(err.message || err).split('\n')[0].slice(0, 120)}`);
    } finally { await page.close(); }
  }
  await browser.close();
}
console.log(JSON.stringify(out));
