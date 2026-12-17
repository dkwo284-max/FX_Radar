# FX Radar

NZD/KRW 환율 추이와 송금 타이밍을 보여 주는 개인 앱입니다. https://dkwo284-max.github.io/FX_Radar/

- 데이터: ECB 기준환율(frankfurter.dev) 2년치, 평일 하루 1회. 업체별 송금 견적은 Wise 공개 비교 API가 응답할 때만.
- 신호: 지금 환율이 최근 1년 중 어디쯤인지(백분위)와 30·90일 평균 대비 흐름. 예측이 아니라 위치입니다.
- 목표 환율: `config.json` 의 `alerts` 에 원 단위로 넣으면, 그 선을 넘는 날 기록되고 My Hub 경고에 뜹니다.
  저장소 Secrets 에 `TELEGRAM_BOT_TOKEN`·`TELEGRAM_CHAT_ID` 가 있으면 텔레그램으로도 보냅니다.
- 갱신: `.github/workflows/update.yml` (평일 UTC 16:37, 예비 20:07). AI 사용 0회.
- 연간 송금 한도(송금 탭): 한국 → 해외 무증빙 송금 연 미화 10만 달러(2026년~, 전 금융권 합산)를 '내 송금 성적표' 기록으로 계산해 남은 한도를 NZD·원화로 보여 줍니다.
  규칙 숫자·확인 필요 항목·출처는 `web/data/remit-rules.json` 에만 있고(확인일 함께 갱신), 계산은 `web/limit.js`(검사: `node tests/limit_test.js`).
  송금 기록·월말 잔액은 브라우저 localStorage 에만 저장되고 저장소에 올라가지 않습니다.
- 송금 관리 코드(`web/sync.js`): 상단 '👤 코드 연결'에 사람별 코드를 넣으면 송금 기록·정기 계획·월말 잔액·이주비 상한·목표 환율이 English Trainer 워커(`/api/appstate?app=fxradar`)에 코드별로 저장돼 기기 간에 이어집니다. 서버에는 코드의 해시만 키로 남고, 코드는 저장소에 적지 않습니다. 코드가 없으면 예전처럼 이 기기에만 저장.
- 규정 감시: `scripts/rules_watch.py` 가 하루 한 번 국가법령정보센터 외국환거래규정 머리말(시행일·고시 번호)을 확인해 `web/data/rules-watch.json` 에 남기고, 바뀌면 텔레그램·My Hub 알림.
- 시각화(`web/index.html`): 전망 탭 추이 차트의 오른쪽 '앞으로' 칸에 기간 끝 범위(68%·90%)와 확률 사다리(±2·4·6·8% 환율에 기간 안에 닿을 확률, `downside`), 아래 띠에 지난 신호 적중·빗나감, ◆ 내 송금 기록, 정기 송금 예정일(`remit.js` → `FXPlanSched`). 원인 분해는 좌우 막대, 업체 견적은 계산기 금액으로 환산한 점 그래프(1위와 차이), 나눠 보내기는 같은 축의 범위 띠. 표는 각 그래프 아래 '표로 보기'에 그대로 있습니다.
- 금액 입력칸(`data-num`)은 나중에 그려지는 칸까지 문서 전체에서 천 단위 쉼표를 넣습니다(`NumFmt.fmtEl`).
- 🏦 은행 탭(`web/nzbanks.js`, 데이터 `web/data/nz-banks.json`): 뉴질랜드 은행 정기예금·통장(수시입출금·보너스·노티스·비은행) 금리와 오클랜드 지점·ATM(OpenStreetMap) — 요약 숫자, 금리 vs 접근성 산점도, 은행별 작은 지도 5개, 접근성·통장 유형 막대, 정기예금 기간 곡선, 비교 열지도 표, 1년 세후 이자 계산기(RWT·PIE). 한국 은행 비교도 이 탭에 있고 송금 탭에는 바로가기만 둡니다. 테스트 `node tests/nzbanks_test.js`.
  - 목적별 추천 순위(`recommend`): 생활비·수시입출금 / 파킹통장 / 정기예금 / ATM·지점 접근성 4가지. 점수 = 금리 점수(항목 안 최저 0~최고 1) × (1−w) + 접근성 점수(오클랜드 지점+ATM, 로그 눈금) × w. w 는 '금리 우선·균형·가까운 은행 우선'(0.15·0.4·0.7)에 항목 배수(생활비 1.5, 파킹 0.6, 정기예금 0.35)를 곱한 값. 비은행 제외, 은행마다 가장 좋은 상품 하나.
  - 출금 조건(`sv[].wd`: k = fee 무료 출금 횟수 제한·초과 수수료 / bonus 출금 횟수가 보너스 조건 / notice 통지 후 출금 / free 제한 없음 / chk 확인 필요, t·d 설명, src, off). fee 통장은 생활비 통장 순위에서 빼고 파킹통장 순위에만 넣습니다.
  - 공식 금리: `node scripts/official_rates.js`(확인만) / `--apply`(반영)로 ANZ·BNZ·Heartland·SBS·Kiwibank 공식 금리를 헤드리스 브라우저로 읽어 `off`(확인한 기간·확인일·출처)를 기록합니다. 화면에는 ✓ 공식 / 비교 사이트로 구분해 보여요. Kiwibank는 공식 페이지가 쓰는 금리 API(rates.kiwibank.co.nz)를 그 페이지 안에서 불러 읽습니다. ASB·Westpac·TSB·Rabobank는 사이트가 자동 접속을 막아(403) 비교 사이트 값을 씁니다. 은행 사이트가 허용된 Claude 세션에서 실행합니다(GitHub Actions에서는 돌리지 않음).
  - 💵 USD 외화예금(`usd`: rows[] = bank·st(ok 공식 / srch 검색 결과 / na 확인 못 함)·call 외화통장 연 %·min 이자 최소 잔액·fee 월 수수료·waive 환급 기준·td 외화 정기예금 d30~d365·tdMin·off·src, notes·nsrc): 은행별 외화통장 금리 막대, 같은 은행 USD vs NZD 기간별 선, 환율만의 1년 결과 범위(fx.json 의 NZD/USD 시계열로 계산) vs 1년 이자 띠, USD 1년 세후 이자 계산기(월 수수료·최소 잔액 반영), 표. `official_rates.js`가 ANZ 외화 금리 페이지(USD 열)·BNZ 외화통장 페이지(USD 구간·월 수수료)·Kiwibank API(FCA USD)를 함께 읽어요. ASB·Westpac은 자동 접속이 막혀 웹 검색으로만 확인합니다(공식 미확인 표시).
- 🧭 송금 경로 시나리오·📈 은행 이자 vs IBKR 예치금 이자(`web/routes.js`, 데이터 `web/data/routes.json`, 은행 탭): 원화를 ① NZD로 보내 NZ 은행 예치 ② USD로 보내 NZ 은행 USD 예금 ③ USD로 보내 IBKR에 두고 필요할 때 NZD로 환전 ④ 토스뱅크 USD → IBKR ⑤ USD → IBKR에서 바로 NZD로 바꿔 NZ 정기예금 ⑥ NZD → IBKR에서 달러로 — 를 금액·보관 기간·우대율·세율·환율 가정으로 비교합니다(우대율·환율 가정 슬라이더를 움직이는 동안 순위가 바로 바뀌고, 손을 떼면 위 결론 문장과 저장값이 바뀜). 막대는 비용(한국 환전 마진·수수료·현지 환전)과 세후 이자를 좌우로 쌓고 남는 돈을 눈금으로, USD로 들고 있는 경로는 지난 2년 같은 기간의 환율 범위를 수염선으로 보여 줘요(fx.json 시계열로 계산). IBKR 이자는 첫 US$1만(NZD는 NZ$1.5만) 무이자, 계좌 총자산 US$10만 미만이면 비율만큼 감액을 반영한 실효 이율로 NZ 은행 정기예금·통장·USD 외화예금과 비교합니다. IBKR 공식 사이트는 이 환경에서 열리지 않아 금리·수수료는 웹 검색으로 확인한 값(◐ 표시)이고, NZ 은행의 USD→NZD 환전 마진은 Kiwibank 공시 환율과 시장 환율 차이로 잡은 추정치예요. 바꿀 때 `checked`·`asof`·`st`·`src`를 함께 고치세요. 테스트 `node tests/routes_test.js`. IBKR 쪽에는 정기예금을 뺀 언제든 꺼내는 돈(파킹)끼리 비교도 있어요: 원화 금액(₩100만~₩10억, 로그 눈금)마다 IBKR 달러가 NZ 은행 USD 외화통장·NZD 수시입출금·NZD 파킹 최고보다 이자가 많은 구간을 띠로 보여 주고, 1년 뒤 NZD로 바꾸는 비용까지 친 비교도 함께 표시해요(`parkCmp`).
- 은행 탭 묶음(`web/banksub.js`): 은행 탭 위 막대에서 ⭐ 요약 · 🇳🇿 NZD 예금 · 💵 달러·IBKR · 🇰🇷 송금 · 📍 지점·ATM · 📚 전체 중 하나를 고르면 그 묶음 섹션만 보여요. 고른 묶음은 이 기기에 저장되고 주소(`#bank/usd` 등)로 바로 열 수 있어요. 각 섹션의 `data-bg`가 속한 묶음 목록이에요. 요약에는 묶음별 핵심 숫자 카드가 있어요.
- 한국 은행 비교(`web/krbanks.js`, 데이터 `web/data/kr-banks.json`): 송금 탭에서 원화→NZD 환전 비용(₩100만 기준)·NZD 예금 금리(한국 vs 뉴질랜드)·한국 은행별 송금 총비용(환율 마진·한국 수수료·NZ 수수료 쌓은 막대, 금액·우대율·받는 은행 입력)과 금액별 총비용 띠 그래프. 값은 웹에서 찾은 공식 페이지·기사로 손으로 넣었고 항목마다 확인 수준(✓ 공식 / ◐ 2차 / ? 확인 필요)과 출처를 붙입니다. 바꿀 때 `checked`·`src`·`status`를 함께 고치세요. 매주 월요일 Claude 예약 작업이 웹 검색으로 다시 확인해 바뀐 값만 고치고 `changes`(화면의 '확인에서 바뀐 것')에 남깁니다. 기한 있는 이벤트는 `until`이 지나면 화면이 자동으로 '확인 필요'로 바꾸고, NZD로 못 보내는 곳은 `nzd: false`. 테스트 `node tests/krbanks_test.js`.
- 로컬 확인: `python scripts/fx.py && python -m http.server -d web 8000`
