# 가계부 — 부부 공용 (Ezi 가계부 웹앱)

구글 시트를 데이터베이스로, GitHub Pages를 화면으로 쓰는 모바일 가계부입니다.
아이폰 사파리에서 **홈 화면에 추가**하면 앱처럼 열립니다.

## 화면

| 탭 | 내용 |
| --- | --- |
| **대시보드** | 이번 달 수입·지출·순수입, 결제수단별 지출 도넛 차트, 사용자별(정일 vs 유진) 지출 비교, 최근 내역 |
| **내역** | 빠른 수입/지출 입력, 월별 목록, 삭제, CSV 내보내기·가져오기 |
| **고정지출** | 구독·공과금 목록, 이번 달 납부 체크, 합계/미납 계산, 추가·수정·삭제 |
| **통장** | 월급 입력 → 고정지출 35% · 생활비 30% · 저축·투자 25% · 비상금 10% 자동 배분, 비율·목표 직접 수정, 이번 달 이체 체크 |
| **설정** | 구글 Apps Script 웹 앱 URL 연결, 시트 불러오기/저장하기, 월급 기준액, 사용자 이름, JSON 백업·복원 |

상단의 `전체 / 정일 / 유진` 필터는 대시보드와 내역 목록에 바로 적용됩니다.

## 데이터가 저장되는 곳

- **이 기기 브라우저(localStorage)** — 기본 동작. 서버로 아무것도 보내지 않습니다.
- **내 구글 시트** — 설정에서 Apps Script 웹 앱 URL을 넣었을 때만, 사용자가 `시트에서 불러오기` / `시트로 저장하기`를 누를 때 통신합니다.

이 저장소에는 시트 ID, 금액, 고정지출 내역, 이름·연락처 같은 개인정보가 **들어 있지 않습니다.**
모든 실제 값은 사용자의 브라우저와 사용자의 구글 시트에만 있습니다.

## 구글 시트 연결하기

1. 가계부로 쓸 구글 시트를 만들고, 아래 4개 탭을 준비합니다.
   - `거래내역` : ID | 날짜 | 구분 | 카테고리 | 내용 | 금액 | 결제수단 | 사용자 | 메모
   - `고정지출` : ID | 항목명 | 금액 | 결제일 | 결제수단 | 담당 | 이번달체크 | 비고
   - `통장쪼개기` : 통장명 | 역할 | 비율(%) | 목표금액 | 이체완료 | 메모
   - `설정` : 키 | 값
   (탭이 없으면 스크립트의 `setup()`이 헤더까지 만들어 줍니다.)
2. 시트에서 **확장 프로그램 → Apps Script**를 열고 [`apps-script/Code.gs`](apps-script/Code.gs) 내용을 붙여 넣습니다.
3. 편집기에서 `setup` 함수를 한 번 실행해 권한을 허용합니다.
4. **배포 → 새 배포 → 유형: 웹 앱**, 실행 계정 **나**, 액세스 **모든 사용자**로 배포하고 웹 앱 URL(`.../exec`)을 복사합니다.
5. 앱의 **설정 → 구글 시트 연동**에 URL을 붙여 넣습니다. (URL은 이 브라우저에만 저장됩니다.)
6. `시트에서 불러오기`로 시트 데이터를 이 기기로 가져오고, `시트로 저장하기`로 이 기기 데이터를 시트에 씁니다.

### API

`Code.gs`는 아래 두 진입점만 엽니다. (CORS 사전 요청이 없는 `GET` / `text/plain POST`만 사용)

- `GET  .../exec` → `{ ok:true, data:{ transactions, fixed, accounts, settings, syncedAt } }`
- `POST .../exec` (JSON 본문)
  - `{ action:'replaceAll', transactions, fixed, accounts, settings }` — 4개 탭 전체 교체
  - `{ action:'addTx', transaction }` / `{ action:'deleteTx', id }`
  - `{ action:'addFixed', fixed }` / `{ action:'updateFixed', fixed }` / `{ action:'deleteFixed', id }` / `{ action:'setFixedChecked', id, checked }`
  - `{ action:'saveAccounts', accounts }` / `{ action:'saveSettings', settings }`

## 로컬에서 열기

```bash
python3 -m http.server 8000
# http://localhost:8000
```

## 파일

```
index.html            화면 구조
style.css             스타일 (모바일 우선, 라이트 테마)
app.js                상태·계산·차트·CSV·시트 연동
manifest.json         PWA 매니페스트 (홈 화면 추가)
sw.js                 오프라인 앱 껍데기 캐시
icon.svg, icons/      앱 아이콘
apps-script/Code.gs   구글 시트 백엔드
```

## 참고

- 고정지출의 `이번달체크`는 시트에 TRUE/FALSE 한 칸으로 저장됩니다. 앱은 체크한 달을 함께 기억하고, 시트에서 불러올 때 TRUE는 그 달 납부로 봅니다.
- CSV는 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM으로 내보냅니다.
- 무료 GitHub Pages는 공개 저장소에서 동작하므로, 이 앱에는 **기본값·샘플 금액조차 실제 값으로 넣지 않았습니다.**
