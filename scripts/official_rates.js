// 뉴질랜드 은행 공식 금리 페이지를 헤드리스 브라우저로 열어 정기예금·통장 금리를 읽고 web/data/nz-banks.json 에 반영합니다.
// 사용: node scripts/official_rates.js          → 읽은 값과 지금 파일과의 차이만 출력
//       node scripts/official_rates.js --apply  → 파일에 반영(공식으로 확인한 칸은 off 에 기록)
// Claude 세션(은행 사이트가 허용된 네트워크)에서 돌립니다. 은행이 자동 접속을 막으면(403) 그 은행은 건너뜁니다.
// ASB·Westpac·TSB·Rabobank 는 자동 접속을 막아요. Kiwibank 는 공식 페이지가 쓰는 금리 API(rates.kiwibank.co.nz)를 읽어요(그 호스트가 허용돼야 함).
// USD 외화예금(usd.rows): ANZ 외화 금리 페이지(통장·정기예금 USD 열), BNZ 외화통장 페이지(USD 구간·월 수수료), Kiwibank API(FCA USD 구간)를 읽어요.
'use strict';
const fs = require('fs');
const path = require('path');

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
    apiSv: { 'kiwi-call': /^Online Call base rate \(active\)$/, 'kiwi-notice32': /^Notice Saver 32 days .*\(active\)$/, 'kiwi-notice90': /^Notice Saver 90 days .*\(active\)$/ }, apiUsd: true },
  // USD 외화예금
  { bank: 'ANZ', url: 'https://www.anz.co.nz/rates-fees-agreements/foreign-exchange-international/', title: 'ANZ — 외화통장·외화 정기예금 금리 (공식)', usd: 'anz', date: /current from\s+\w+,?\s+(\d{1,2}\s+\w+\s+\d{4})/ },
  { bank: 'BNZ', url: 'https://www.bnz.co.nz/personal-banking/international/foreign-currency-accounts', title: 'BNZ — Foreign Currency Accounts 금리·수수료 (공식)', usd: 'bnz', date: /indicative interest rates as at:[^,|]*,\s*(\d{1,2} \w+ \d{4})/ },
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
const isoDate = (d) => { if (!d) return null; d = String(d).replace(/\s+/g, ' '); if (/^\d{4}-/.test(d)) return d; const t = Date.parse(`${d} UTC`); return Number.isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };

// ── USD 외화예금 읽기 (flat 텍스트 또는 API 행 → usd.rows 에 넣을 값). 못 읽은 칸은 빼고 돌려줌 ──
const USD_TD = { d30: '30 days', d60: '60 days', d90: '90 days', d180: '180 days', d365: '365 days' };
// ANZ: 통화 열 머리(USD AUD GBP …) 다음 줄마다 통화 수만큼 값이 나옴 → USD 열 위치로 읽음
function usdAnz(text) {
  const tk = text.split(' | ').map((s) => s.trim()).filter(Boolean), out = {};
  const cols = (h) => { const i = tk.indexOf(h); if (i < 0) return null; const cur = []; let j = i + 1; while (/^[A-Z]{3}$/.test(tk[j] || '')) cur.push(tk[j++]); const k = cur.indexOf('USD'); return k < 0 ? null : { j, k }; };
  const cell = (c, label) => { const i = tk.indexOf(label, c.j); return i < 0 ? null : tk[i + 1 + c.k]; };
  const num = (s) => { const m = s && s.match(/^([\d.]+)% p\.a\.?$/); return m ? +m[1] : null; };
  const a = cols('Foreign currency accounts');
  if (a) { const v = num(cell(a, 'On call')); if (v != null) out.call = v; }
  const t = cols('Foreign currency term deposits');
  if (t) {
    const m = (cell(t, 'Minimum deposit') || '').match(/^USD ([\d,]+)$/); if (m) out.tdMin = +m[1].replace(/,/g, '');
    const td = {}; for (const [k, l] of Object.entries(USD_TD)) { const v = num(cell(t, l)); if (v != null) td[k] = v; }
    if (Object.keys(td).length === Object.keys(USD_TD).length) out.td = td;
  }
  return out;
}
// BNZ: "USD 10,000 10,000 to 19,999 | 1.94% 20,000 to … | 500,000 plus | 1.94%" 구간 표 + "United States USD 6.50 65,000" 수수료 표
function usdBnz(text) {
  const out = {}, row = text.match(/\|\s*USD\s+([\d,]+)\s+(\d[\d,]* (?:to|plus).+?)\|\s*[A-Z]{3}\s+[\d,]+\s+\d/);
  if (row) {
    const tiers = [...row[2].matchAll(/([\d,]+) (?:to [\d,]+|plus)\s*\|\s*([\d.]+)%/g)].map((m) => [+m[1].replace(/,/g, ''), +m[2]]);
    if (tiers.length) { out.tiers = tiers; out.min = +row[1].replace(/,/g, ''); out.call = Math.max(...tiers.map((x) => x[1])); }
  }
  const fee = text.match(/United States\s+USD\s+([\d.]+)\s+([\d,]+)/);
  if (fee) { out.fee = +fee[1]; out.waive = +fee[2].replace(/,/g, ''); }
  return out;
}
// Kiwibank API: product_code FCA · property1 USD 행(잔액 구간별)
function usdKiwi(rows) {
  const r = (rows || []).filter((x) => x.product_code === 'FCA' && x.property1 === 'USD' && x.enabled !== false && /\(active\)/.test(x.name || '') && x.rate != null);
  if (!r.length) return {};
  const tiers = r.map((x) => [Math.round(+x.balance_from || 0), +(+x.rate).toFixed(2)]).sort((a, b) => a[0] - b[0]), pos = tiers.find((x) => x[1] > 0);
  return { call: Math.max(...tiers.map((x) => x[1])), tiers, min: pos ? pos[0] : null };
}

async function main() {
  const { chromium } = require('playwright');
  const apply = process.argv.includes('--apply');
  const J = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await chromium.launch(proxy ? { proxy: { server: proxy } } : {});
  const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', locale: 'en-NZ' });
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Pacific/Auckland' });
  const srcIdx = (title, url) => { let i = J.sources.findIndex((s) => s.u === url); if (i < 0) { J.sources.push({ t: title, u: url }); i = J.sources.length - 1; } return i; };
  const changes = [];
  let usdTouched = false;
  const setUsd = (bank, got, si, asof) => {
    const row = J.usd && J.usd.rows.find((r) => r.bank === bank);
    if (!row || !Object.keys(got).length) { console.log(`  · ${bank} USD 못 읽음`); return; }
    console.log(`✓ ${bank} USD (${asof || today}) ${JSON.stringify(got)}`);
    for (const [k, v] of Object.entries(got)) { const a = JSON.stringify(row[k]), b = JSON.stringify(v); if (a !== b) changes.push(`${bank} USD ${k}: ${a ?? '—'} → ${b}`); }
    if (apply) { Object.assign(row, got); row.st = 'ok'; row.asof = asof || today; row.off = { asof: today, src: si }; if (!row.src.includes(si)) row.src.unshift(si); usdTouched = true; }
  };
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
      if (site.apiUsd) {
        const up = rows.filter((x) => x.product_code === 'FCA' && x.property1 === 'USD').map((x) => String(x.updated_at || '').slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().pop();
        setUsd(site.bank, usdKiwi(rows), si, up);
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
    if (site.usd) { setUsd(site.bank, site.usd === 'anz' ? usdAnz(text) : usdBnz(text), si, dm ? asof : null); continue; }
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
  if (apply) { J.official_checked = today; if (usdTouched) J.usd.checked = today; fs.writeFileSync(FILE, JSON.stringify(J, null, 1) + '\n'); console.log(`반영: ${FILE}`); }
}
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
module.exports = { usdAnz, usdBnz, usdKiwi, flat };
