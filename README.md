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
- 로컬 확인: `python scripts/fx.py && python -m http.server -d web 8000`
