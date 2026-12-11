// 뉴질랜드 은행 공식 금리 페이지를 헤드리스 브라우저로 열어 정기예금·통장 금리를 읽고 web/data/nz-banks.json 에 반영합니다.
// 사용: node scripts/official_rates.js          → 읽은 값과 지금 파일과의 차이만 출력
//       node scripts/official_rates.js --apply  → 파일에 반영(공식으로 확인한 칸은 off 에 기록)
// Claude 세션(은행 사이트가 허용된 네트워크)에서 돌립니다. 은행이 자동 접속을 막으면(403) 그 은행은 건너뜁니다.
// ASB·Westpac·TSB·Rabobank 는 자동 접속을 막아요. Kiwibank 는 공식 페이지가 쓰는 금리 API(rates.kiwibank.co.nz)를 읽어요(그 호스트가 허용돼야 함).
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const FILE = path.join(__dirname, '..', 'web', 'data', 'nz-banks.json');
const TERM = { m3: ['90 days', '3 months'], m6: ['180 days', '6 months'], m9: ['270 days', '9 months'], y1: ['1 year', '12 months'], y2: ['2 years'], y3: ['3 years'], y5: ['5 years'] };
const SITES = [
  { bank: 'ANZ', url: 'https://www.anz.co.nz/rates-fees-agreements/term-deposits/', title: 'ANZ — Term deposit rates (공식)', after: 'Term deposit rates', until: 'ANZ Term Deposits', date: /current from \w+,? (\d{1,2} \w+ \d{4})/ },
  { bank: 'ANZ', url: 'https://www.anz.co.nz/rates-fees-agreements/personal-accounts/', title: 'ANZ — Bank account rates (공식)', date: /current from \w+,? (\d{1,2} \w+ \d{4})/,
    sv: { 'anz-serious': /Serious Saver account[^%]{0,120}?\$0\.00 \+[^%]{0,20}?([\d.]+)% p\.a\.[^%]{0,20}?[\d.]+% p\.a\.[^%]{0,20}?([\d.]+)% p\.a\./, 'anz-online': /ANZ Online account[^%]{0,80}?\$0\.00 \+[^%]{0,20}?([\d.]+)% p\.a\./ } },
  { bank: 'BNZ', url: 'https://www.bnz.co.nz/support/rates-and-fees/essentials/rates-and-fees-for-our-products', title: 'BNZ — Rates and fees for our products (공식)', after: 'Term deposit rates', until: 'Term PIE', date: /Term deposit rates \| Rates effective as at (\d{4}-\d{2}-\d{2})/,
    sv: { 'bnz-rapid': /Rapid Save rate[^%]{0,90}?Interest\s+([\d.]+)% p\.a\./ } },
  { bank: 'Heartland', url: 'https://www.heartland.co.nz/savings-and-deposits/interest-rates', title: 'Heartland — Interest rates (공식)', after: 'Term Deposit and Term PIE interest rates', until: 'Everyday account', date: /current as at \w+,? (\d{1,2} \w+ \d{4})/,
    sv: { 'heartland-digital': /Digital Saver\s+([\d.]+)% p\.a\./, 'heartland-notice32': /32 day Notice Saver\s+([\d.]+)% p\.a\./, 'heartland-notice90': /90 day Notice Saver\s+([\d.]+)% p\.a\./ } },
  { bank: 'SBS Bank', url: 'https://www.sbsbank.co.nz/investing/term-investments', title: 'SBS Bank — Term investments (공식)', sbs: true },
  // Kiwibank: 공식 페이지의 금리 칸이 이 API 값으로 채워짐. 이름(name)으로 개인 상품만 고름(사업자용 BB·Business 제외)
  { bank: 'Kiwibank', page: 'https://www.kiwibank.co.nz/personal-banking/investments/term-deposits/', api: 'https://rates.kiwibank.co.nz/api/v1/rates?page_size=1000', title: 'Kiwibank — 공식 금리 API (kiwibank.co.nz 금리 칸의 원본)',
    apiTd: { m3: /^Term Deposit 90 days \$1,000 \+ \(active\)$/, m6: /^Term Deposit 6 months \$1,000 \+ \(active\)$/, m9: /^Term Deposit 9 months \$1,000\+ \(active\)$/, y1: /^Term Deposit 1 year \$1,000 \+ \(active\)$/, y2: /^Term Deposit 2 year \$1,000 \+ \(active\)$/, y3: /^Term Deposit 3 year \$1,000 \+ \(active\)$/, y5: /^Term Deposit 5 year \$1,000 \+ \(active\)$/ },
    apiSv: { 'kiwi-call': /^Online Call base rate \(active\)$/, 'kiwi-notice32': /^Notice Saver 32 days .*\(active\)$/, 'kiwi-notice90': /^Notice Saver 90 days .*\(active\)$/ } },
];

const flat = (t) => t.replace(/[ \t]*\n\s*/g, ' | ');
function parseTerms(t, site) {
  let s = t;
  if (site.after && s.includes(site.after)) s = s.slice(s.indexOf(site.after));
  if (site.until && s.includes(site.until)) s = s.slice(0, s.indexOf(site.until));
  const out = {};
  if (site.sbs) {
    for (const m of s.matchAll(/([\d.]+) \| % \| per annum \| (\d+) (months|year) fixed/g)) {
      const k = m[3] === 'year' ? `y${m[2]}` : `m${m[2]}`;
      if (TERM[k]) out[k] = +m[1];
    }
    return out;
  }
  for (const [k, labels] of Object.entries(TERM)) {
    for (const l of labels) {
      const m = s.match(new RegExp(`(?:^|\\|)\\s*${l}\\s*(?:\\||\\t|\\s)\\s*([\\d.]+)\\s*%`));
      if (m) { out[k] = +m[1]; break; }
    }
  }
  return out;
}
const isoDate = (d) => { if (!d) return null; if (/^\d{4}-/.test(d)) return d; const t = Date.parse(`${d} UTC`); return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };

(async () => {
  const apply = process.argv.includes('--apply');
  const J = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', locale: 'en-NZ' });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' });
  const srcIdx = (title, url) => { let i = J.sources.findIndex((s) => s.u === url); if (i < 0) { J.sources.push({ t: title, u: url }); i = J.sources.length - 1; } return i; };
  const changes = [];
  for (const site of SITES) {
    if (site.api) {
      let rows = null;
      // 은행 페이지 안에서 페이지가 하듯 API 를 부름(브라우저의 프록시·인증서 설정을 그대로 씀)
      const pg = await ctx.newPage();
      try {
        await pg.goto(site.page, { waitUntil: 'domcontentloaded', timeout: 45000 });
        const res = await pg.evaluate(async (u) => { const r = await fetch(u, { headers: { accept: 'application/json' } }); return { ok: r.ok, status: r.status, j: r.ok ? await r.json() : null }; }, site.api);
        if (!res.ok) { console.log(`✗ ${site.bank} ${res.status} ${site.api}`); await pg.close(); continue; }
        rows = res.j.results || [];
      } catch (e) { console.log(`✗ ${site.bank} ${String(e).slice(0, 120)}`); await pg.close(); continue; }
      await pg.close();
      const pick = (re) => rows.find((x) => x.enabled !== false && re.test(x.name || '') && x.rate != null);
      const si = srcIdx(site.title, site.api), got = {};
      for (const [k, re] of Object.entries(site.apiTd || {})) { const x = pick(re); if (x && +x.rate > 0) got[k] = +(+x.rate).toFixed(2); }
      const row = J.td.find((r) => r.bank === site.bank);
      console.log(`✓ ${site.bank} 정기예금 (API) ${JSON.stringify(got)}`);
      if (row && Object.keys(got).length) {
        for (const [k, v] of Object.entries(got)) if (row[k] !== v) changes.push(`${site.bank} 정기예금 ${k}: ${row[k] ?? '—'} → ${v}`);
        if (apply) { Object.assign(row, got); row.off = { terms: Object.keys(got), asof: today, src: si }; if (!row.src.includes(si)) row.src.unshift(si); }
      }
      for (const [id, re] of Object.entries(site.apiSv || {})) {
        const x = pick(re), row2 = J.sv.find((r) => r.id === id);
        if (!x || !row2 || !(+x.rate > 0)) { console.log(`  · ${id} 못 읽음`); continue; }
        const rate = +(+x.rate).toFixed(2);
        console.log(`✓ ${id} ${rate}%`);
        if (row2.rate !== rate) changes.push(`${id}: ${row2.rate} → ${rate}`);
        if (apply) { row2.rate = rate; row2.off = { asof: today, src: si }; if (!row2.src.includes(si)) row2.src.unshift(si); }
      }
      continue;
    }
    const page = await ctx.newPage();
    let text = '';
    try {
      const r = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(6000);
      if (!r || r.status() >= 400) { console.log(`✗ ${site.bank} ${r && r.status()} ${site.url}`); await page.close(); continue; }
      text = flat(await page.evaluate(() => document.body.innerText));
    } catch (e) { console.log(`✗ ${site.bank} ${String(e).slice(0, 120)}`); await page.close(); continue; }
    await page.close();
    const dm = site.date ? text.match(site.date) : null, asof = isoDate(dm && dm[1]) || today;
    const si = srcIdx(site.title, site.url);
    if (site.after || site.sbs) {
      const got = parseTerms(text, site), row = J.td.find((r) => r.bank === site.bank);
      console.log(`✓ ${site.bank} 정기예금 (${asof}) ${JSON.stringify(got)}`);
      if (row && Object.keys(got).length) {
        for (const [k, v] of Object.entries(got)) if (row[k] !== v) changes.push(`${site.bank} 정기예금 ${k}: ${row[k] ?? '—'} → ${v}`);
        if (apply) {
          Object.assign(row, got);
          row.off = { terms: Object.keys(got), asof: today, ...(dm ? { eff: asof } : {}), src: si };
          if (!row.src.includes(si)) row.src.unshift(si);
        }
      }
    }
    for (const [id, re] of Object.entries(site.sv || {})) {
      const m = text.match(re), row = J.sv.find((r) => r.id === id);
      if (!m || !row) { console.log(`  · ${id} 못 읽음`); continue; }
      const rate = +(m[2] || m[1]), base = m[2] ? +m[1] : row.base;
      console.log(`✓ ${id} ${rate}%${m[2] ? ` (기본 ${base}%)` : ''}`);
      if (row.rate !== rate) changes.push(`${id}: ${row.rate} → ${rate}`);
      if (m[2] && row.base !== base) changes.push(`${id} 기본: ${row.base ?? '—'} → ${base}`);
      if (apply) { row.rate = rate; if (m[2]) row.base = base; row.off = { asof: today, ...(dm ? { eff: asof } : {}), src: si }; if (!row.src.includes(si)) row.src.unshift(si); }
    }
  }
  await browser.close();
  console.log(changes.length ? `\n바뀐 값:\n- ${changes.join('\n- ')}` : '\n바뀐 값 없음');
  if (apply) { J.official_checked = today; fs.writeFileSync(FILE, JSON.stringify(J, null, 1) + '\n'); console.log(`반영: ${FILE}`); }
})();
