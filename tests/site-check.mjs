import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const base = 'http://127.0.0.1:8765';
const pages = [{ path: '/', name: 'novice' }, { path: '/addons.html', name: 'addon' }, { path: '/barrow-deeps.html', name: 'barrow-deeps' }];
const sizes = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'mobile', width: 390, height: 844 }];
const server = spawn('python3', ['-m', 'http.server', '8765', '--bind', '127.0.0.1'], { stdio: 'ignore' });
let browser;
const failures = [];
const check = (ok, message) => { if (!ok) failures.push(message); };
try {
  await mkdir('site-screenshots', { recursive: true });
  for (let i = 0; i < 40; i++) {
    try { const r = await fetch(base, { method: 'HEAD' }); if (r.ok) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({ headless: true });
  for (const size of sizes) {
    const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, deviceScaleFactor: 1 });
    for (const item of pages) {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('response', r => { if (r.url().startsWith(base) && r.status() >= 400) errors.push('HTTP ' + r.status() + ': ' + r.url()); });
      const response = await page.goto(base + item.path, { waitUntil: 'networkidle', timeout: 30000 });
      check(response?.ok(), size.name + ' ' + item.name + ': page unavailable');
      await page.screenshot({ path: 'site-screenshots/' + item.name + '-' + size.name + '.png', fullPage: true });
      const info = await page.evaluate(() => ({
        broken: [...document.images].filter(x => !x.complete || x.naturalWidth === 0).map(x => x.src),
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth + 2,
        internalLinks: [...document.querySelectorAll('a[href]')].map(x => x.getAttribute('href')).filter(x => x && !x.startsWith('#') && !/^https?:|^mailto:/.test(x)),
        body: document.body.innerText
      }));
      check(!info.broken.length, size.name + ' ' + item.name + ': broken images: ' + info.broken.join(', '));
      check(!info.horizontalOverflow, size.name + ' ' + item.name + ': horizontal overflow');
      check(!errors.length, size.name + ' ' + item.name + ': ' + errors.join('; '));
      check(!/beget\.tech|чат гильдии/i.test(info.body), size.name + ' ' + item.name + ': forbidden public text');
      for (const href of info.internalLinks) {
        const url = new URL(href, base + item.path);
        if (url.origin === base) {
          const r = await fetch(url, { method: 'HEAD' });
          check(r.ok, size.name + ' ' + item.name + ': broken link ' + href + ' (' + r.status + ')');
        }
      }
      if (item.name === 'barrow-deeps') {
        check(await page.locator('article.boss').count() === 5, size.name + ' five bosses');
        check(await page.locator('svg.arena').count() === 5, size.name + ' five diagrams');
        check(await page.locator('article.boss .phasebox').count() === 5, size.name + ' five phase sections');
        check(await page.locator('#classbuffs').count() === 0, size.name + ' no generic buff section');
        const missingAnchors = await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => h.length > 1 && !document.getElementById(h.slice(1))));
        check(!missingAnchors.length, size.name + ' missing anchors: ' + missingAnchors.join(', '));
        check(await page.locator('article.boss a.go').count() === 5, size.name + ' five kill links');
        await page.locator('#composition summary').click();
        check(await page.locator('[data-player-slot]').count() === 50, size.name + ' fifty dynamic markers');
        check(await page.locator('[data-class-slot]').count() === 10, size.name + ' ten class selectors');
        const marks = page.locator('[data-player-slot="0"]');
        await page.locator('#class-0').selectOption('warrior');
        await page.locator('#slot-0').fill('TestTank');
        check((await marks.locator('.marker-name').allTextContents()).every(x => x === 'TestTank'), size.name + ' name updates all diagrams');
        check((await marks.locator('.marker-bg').evaluateAll(xs => xs.map(x => x.getAttribute('fill')))).every(x => x === '#C79C6E'), size.name + ' class color updates all diagrams');
        await page.locator('#class-1').selectOption('druid');
        check(await page.locator('[data-player-slot="1"][data-role="dps"]').count() === 3, size.name + ' flexible seventh DPS');
        await page.reload({waitUntil:'domcontentloaded'});
        await page.locator('#composition summary').click();
        check(await page.locator('#slot-0').inputValue() === 'TestTank', size.name + ' local name persistence');
        check(await page.locator('#class-0').inputValue() === 'warrior', size.name + ' local class persistence');
        check((await marks.locator('.marker-name').allTextContents()).every(x => x === 'TestTank'), size.name + ' names restored on diagrams');
        await page.locator('#clear').click();
        check(await page.locator('#slot-0').inputValue() === '', size.name + ' clear name');
        check(await page.locator('#class-0').inputValue() === '', size.name + ' clear class');
        check((await marks.locator('.marker-name').allTextContents()).every(x => x === 'Т1'), size.name + ' restore default labels');
        check((await marks.locator('.marker-bg').evaluateAll(xs => xs.map(x => x.getAttribute('fill')))).every(x => x === '#7896bd'), size.name + ' restore default icons');
        await page.locator('#composition summary').click();
      }
      await page.close();
    }
    await context.close();
  }
} catch (e) {
  failures.push(String(e.stack || e));
} finally {
  await browser?.close();
  server.kill();
}
if (failures.length) {
  console.error('SITE CHECK FAILED:\n' + failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('SITE CHECK PASSED: 6 screenshots saved in site-screenshots/');
}
