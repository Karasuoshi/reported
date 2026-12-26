import { chromium } from 'playwright';
import { mkdir, readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const base = 'http://127.0.0.1:8765';
const pages = [{ path: '/', name: 'home' }, { path: '/addons.html', name: 'addon' }, { path: '/barrow-deeps.html', name: 'barrow-deeps' }, { path: '/hyjal-summit.html', name: 'hyjal-summit' }, { path: '/roster-60.html', name: 'roster-60' }];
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
      const forbidden = await page.evaluate(() => {
        const linkText = [...document.querySelectorAll('a[href]')].map(a => a.href + ' ' + a.textContent).join(' ');
        return /chatgpt|chat\.openai\.com|put-novichka|пут[ьи] новичка/i.test(document.title + ' ' + document.body.innerText + ' ' + linkText);
      });
      check(!forbidden, size.name + ' ' + item.name + ': obsolete or ChatGPT references');
      if (item.name !== 'home') {
        const tabs=page.locator('.site-nav').first();
        const destinations=await tabs.locator('a').evaluateAll(xs=>xs.map(a=>a.getAttribute('href')).filter(x=>!x.startsWith('#')));
        check(JSON.stringify(destinations)===JSON.stringify(['./','hyjal-summit.html','barrow-deeps.html','addons.html','roster-60.html']),size.name+' '+item.name+' shared site navigation');
        check(await tabs.locator('[aria-current="page"]').getAttribute('href')===item.path.slice(1),size.name+' '+item.name+' current tab');
      }
      if (item.name === 'home') {
        const links=await page.locator('main nav a').evaluateAll(xs=>xs.map(a=>a.getAttribute('href')));
        check(JSON.stringify(links)===JSON.stringify(['hyjal-summit.html','barrow-deeps.html','addons.html','roster-60.html']),size.name+' exactly four home sections');
        check(await page.locator('a[href]').count()===4,size.name+' exactly four home links');
        check(await page.title()==='Reported — рейды, аддоны и ростер',size.name+' correct home title');
        check(await page.locator('meta[property="og:title"]').getAttribute('content') === 'Reported — рейды, аддоны и ростер',size.name+' correct sharing title');
        check(await page.locator('meta[property="og:description"]').getAttribute('content') === 'WoW Forever: Hyjal Summit, Barrow Deeps, аддоны и ростер Reported.',size.name+' correct sharing description');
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
      if (item.name === 'hyjal-summit') {
        check(await page.locator('article.boss').count() === 13, size.name + ' thirteen Hyjal bosses');
        check(await page.locator('svg.arena').count() === 13, size.name + ' thirteen Hyjal diagrams');
        check(await page.locator('article.boss .phasebox').count() === 13, size.name + ' thirteen phase sections');
        check(await page.locator('article.boss .rolecard').count() === 39, size.name + ' thirty-nine role cards');
        check(await page.locator('[data-player-slot]').count() === 260, size.name + ' 260 role markers');
        check(await page.locator('[data-class-slot]').count() === 20, size.name + ' twenty selectors');
        check(await page.locator('#council [data-role="tank"]').count() === 4, size.name + ' four Council tanks');
        check(await page.locator('#nythus [data-role="heal"]').count() === 6, size.name + ' six Nythus healers');
        const missingAnchors = await page.evaluate(() => [...document.querySelectorAll('a[href^="#"]')].map(a => a.getAttribute('href')).filter(h => h.length > 1 && !document.getElementById(h.slice(1))));
        check(!missingAnchors.length, size.name + ' Hyjal missing anchors: ' + missingAnchors.join(', '));
        await page.locator('#composition summary').click();
        const marks=page.locator('[data-player-slot="0"]');
        await page.locator('#class-0').selectOption('warrior');
        await page.locator('#slot-0').fill('TestTank');
        check((await marks.locator('.marker-name').allTextContents()).every(x=>x==='TestTank'), size.name + ' Hyjal dynamic names');
        check((await marks.locator('.marker-bg').evaluateAll(xs=>xs.map(x=>x.getAttribute('fill')))).every(x=>x==='#C79C6E'), size.name + ' Hyjal dynamic classes');
        await page.reload({waitUntil:'domcontentloaded'});
        await page.locator('#composition summary').click();
        check(await page.locator('#slot-0').inputValue()==='TestTank' && await page.locator('#class-0').inputValue()==='warrior', size.name + ' Hyjal persistence');
        await page.locator('#clear').click();
        check((await marks.locator('.marker-name').allTextContents()).every(x=>x==='Т1'), size.name + ' Hyjal reset');
        await page.locator('#composition summary').click();
      }

      if (item.name === 'roster-60') {
        check(await page.locator('.player').count() === 23, size.name + ' twenty-three roster players');
        check(await page.locator('.player[data-gs=""]').count() === 0, size.name + ' all twenty-three GS values available');
        check(await page.locator('.player[data-gs="0"]').count() === 0, size.name + ' no false zero GS');
        check(await page.locator('.player a.profile').count() === 23, size.name + ' twenty-three profile links');
        const profileUrls = await page.locator('.player a.profile').evaluateAll(xs=>xs.map(x=>x.href));
        check(profileUrls.every(x=>x.startsWith('https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory/character/')), size.name + ' every profile is official Blizzard Armory');
        for (const id of ['abbat-failblink','iness-orkovna','wingus-ayboleet','wandering-fingers']) {
          const row=page.locator('.player[data-id="'+id+'"]');
          check(Number(await row.getAttribute('data-gs'))>0, size.name + ' recovered missing equipment '+id);
          check(!(await row.locator('.spec strong').innerText()).includes('не открыт'), size.name + ' recovered talents '+id);
        }
        check((await page.locator('.eyebrow').textContent()).includes('26 декабря 2026'), size.name + ' current refresh date');
        check(await page.locator('.player[data-id="magga-no"] .spec strong').innerText() === 'Воздаяние', size.name + ' updated Magga specialization');
        check(await page.locator('.player[data-id="boris-bulletproof"] .spec strong').innerText() === 'Бой', size.name + ' updated Boris specialization');
        check(await page.locator('.player[data-id="the-amper"] .spec strong').innerText() === 'Тьма', size.name + ' new Amper specialization');
        check(await page.locator('.site-nav a[aria-current="page"]').getAttribute('href') === 'roster-60.html', size.name + ' active roster section');
        check(!/информация для|для рейд.?лидера|для рла/i.test(await page.locator('body').innerText()), size.name + ' no contextual filler');
        check(await page.locator('.classicon img').count() === 23, size.name + ' game class icons on every player');
        check(await page.locator('.filter img').count() === 9, size.name + ' game icons on class filters');
        check(await page.locator('.classicon svg,.filter svg').count() === 0, size.name + ' no replacement class drawings');
        check(await page.locator('.guild-badge').count() === 11, size.name + ' eleven Kamasutra badges');
        for (const name of ['Unholy Magic','Batranik Zugzug','Boris Bulletproof','Cnupm Htwoo','Кракатёнок Роман','Destroyme Solo','Shammy Black','Youpz Toodey','Опаопа Оопапа','The Amper','Разритель Дупла']) {
          const row = page.locator('.player[data-name="'+name+'"]');
          check(await row.locator('.guild-badge').innerText() === '(Kamasutra)', size.name + ' guild badge '+name);
          check((await row.locator('a.profile').getAttribute('href')).startsWith('https://worldofwarcraft.blizzard.com/en-us/forever/eu/armory/character/'), size.name + ' correct Armory '+name);
          check(Number(await row.getAttribute('data-gs')) > 0, size.name + ' available GS '+name);
        }
        await page.locator('#search').fill('Kamasutra');
        check(await page.locator('.player:visible').count() === 11, size.name + ' guild search');
        await page.locator('#search').fill('Спирт');
        check(await page.locator('.player:visible').getAttribute('data-id') === 'cnupm-htwoo', size.name + ' Cyrillic alias for Cnupm');
        await page.locator('#search').fill('');
        await page.locator('[data-filter="Warrior"]').click();
        check(await page.locator('.player:visible').count() === 1, size.name + ' warrior filter');
        await page.locator('.player[data-class="Warrior"] input').check();
        check((await page.locator('#selection-detail').innerText()).includes('Воин × 1'), size.name + ' warrior composition summary');
        await page.locator('#clear').click();
        await page.locator('[data-filter="Shaman"]').click();
        check(await page.locator('.player:visible').count() === 1, size.name + ' shaman filter');
        await page.locator('.player[data-class="Shaman"] input').check();
        check((await page.locator('#selection-detail').innerText()).includes('Шаман × 1'), size.name + ' shaman composition summary');
        await page.locator('#clear').click();
        check(await page.locator('.player[data-group="Reported"]').count() === 12, size.name + ' twelve Reported level 60 players');
        check(await page.locator('.player[data-group="Kamasutra"]').count() === 11, size.name + ' eleven Kamasutra level 60 players');
        await page.locator('[data-filter="Paladin"]').click();
        check(await page.locator('.player:visible').count() === 4, size.name + ' paladin filter');
        await page.locator('[data-filter="all"]').click();
        await page.locator('#search').fill('Эбош');
        check(await page.locator('.player:visible').count() === 1, size.name + ' Cyrillic nickname search');
        check(await page.locator('.player:visible').getAttribute('data-id') === 'ebosh-karasuoshi', size.name + ' correct nickname match');
        await page.locator('#search').fill('does-not-exist');
        check(await page.locator('#empty').isVisible(), size.name + ' empty state');
        await page.locator('#search').fill('');
        await page.locator('#sort').selectOption('gs-asc');
        const ascending = await page.locator('.player').evaluateAll(xs=>xs.map(x=>Number(x.dataset.gs)));
        check(ascending.every((x,i)=>i===0||x>=ascending[i-1]), size.name+' ascending GS');
        await page.locator('#sort').selectOption('gs-desc');
        const descending = await page.locator('.player').evaluateAll(xs=>xs.map(x=>Number(x.dataset.gs)));
        check(descending.every((x,i)=>i===0||x<=descending[i-1]), size.name+' descending GS');
        await page.locator('.player[data-id="magga-no"] input').check();
        await page.locator('.player[data-id="fros-anholia"] input').check();
        check(await page.locator('#selected-count').innerText() === '2', size.name + ' selection count');
        check(await page.locator('#copy').isEnabled(), size.name + ' copy enabled');
        await page.locator('#capacity').selectOption('20');
        await page.reload({waitUntil:'domcontentloaded'});
        check(await page.locator('#selected-count').innerText() === '2', size.name + ' roster persistence');
        check(await page.locator('#capacity').inputValue() === '20', size.name + ' capacity persistence');
        await page.locator('#clear').click();
        check(await page.locator('#selected-count').innerText() === '0', size.name + ' reset selection');
        check(await page.locator('#copy').isDisabled(), size.name + ' copy disabled after reset');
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
  console.log('SITE CHECK PASSED: 10 screenshots saved in site-screenshots/');
}


