# 가위바위비트!

웹캠으로 손동작(가위·바위·보)을 인식해 박자에 맞춰 노트를 치는 2D 리듬 게임입니다.
빌드 과정이 없는 정적 사이트입니다. 저장소 루트가 그대로 웹 루트입니다.

## 배포

카메라는 **HTTPS**(또는 localhost)에서만 켜집니다.

- **GitHub Pages**: 저장소 Settings → Pages → Source "Deploy from a branch" → `main` / `/ (root)` → Save. 1~2분 뒤 `https://<아이디>.github.io/gawibawi-beat/` 로 열립니다.
- **Cloudflare Pages**: Workers & Pages → Create → Pages → "Connect to Git" → 이 저장소 선택 → Framework preset "None", Build command 비움, Build output directory `/`.
- **내 컴퓨터에서 확인**: `python3 -m http.server 8000` 후 `http://localhost:8000`.
  `index.html`을 더블클릭(file://)으로 열면 모듈과 카메라가 막혀 동작하지 않습니다.

실행 중 외부에서 받아오는 것: 손 인식 라이브러리(MediaPipe, jsDelivr), 손 인식 모델(Google 저장소), 글꼴(Google Fonts).
카메라 영상은 브라우저 안에서만 처리하고 어디에도 보내지 않습니다.

## 카메라가 안 켜질 때

"카메라로 플레이"를 누르면 준비 단계(권한 → 인식 프로그램 → 인식 모델)와 멈춘 지점, 원인이 화면에 표시됩니다.
켜진 뒤에는 화면 왼쪽 아래에 "카메라 켜짐 · fps · 손 N개 인식 중" 상태가 계속 보입니다.

- 권한 창이 아예 안 뜬다: https가 아닌 주소, 다른 페이지 안에 끼워진 화면(미리보기·iframe), 메신저·SNS 앱 내장 브라우저, 또는 예전에 차단한 경우입니다.
- iframe으로 넣어야 한다면 `<iframe allow="camera; autoplay">` 를 지정해야 합니다(itch.io는 프로젝트 설정에서 카메라 허용이 필요할 수 있습니다).
- 개발용: `index.html`에서 `window.RPB_MEDIAPIPE = { videoUrl: '손영상.webm' }` 을 `main.js`보다 먼저 지정하면 카메라 대신 영상 파일로 인식을 시험합니다. 같은 객체의 `bundle`·`wasm`·`model` 로 MediaPipe 파일 주소를 바꿔 직접 호스팅할 수도 있습니다.

## 조작

| 모드 | 방법 |
|---|---|
| 카메라 | 화면 왼쪽 노트는 왼손, 오른쪽 노트는 오른손으로 바위✊·가위✌·보✋. 쉬움은 아무 손이나 인정 |
| 키보드 | 왼손 A·S·D / 오른손 J·K·L (바위·가위·보), Space·Esc 일시정지 |
| 터치 | 화면 아래 버튼 6개 |

노트가 판정 링에 닿는 순간 **동작을 바꾸면** 타이밍에 따라 PERFECT/GREAT/GOOD, 미리 동작을 만들어 들고 있으면 GOOD입니다.
긴 노트(홀드)는 끝까지 동작을 유지합니다.

## 밸런스 (js/chart.js 맨 위에서 조정)

| | 쉬움 | 보통 | 어려움 |
|---|---|---|---|
| 판정 범위 ±ms (PERFECT/GREAT/GOOD) | 110/180/280 | 90/150/240 | 70/120/200 |
| 노트 표시 시간 | 2.3초 | 1.9초 | 1.55초 |
| 같은 손 최소 간격 | 0.55초 | 0.42초 | 0.34초 |
| 평균 밀도(노트/초) | 0.8~1.0 | 1.4~1.9 | 2.0~2.5 |
| 최대 밀도(4초 구간) | 1.25~1.75 | 2.25~3.0 | 3.25~4.0 |
| 동작 | 처음엔 바위·보만, 28% 지점부터 가위 | 10% 지점부터 가위, 양손 동시(같은 동작) | 처음부터 3종, 양손 동시(다른 동작) |
| 미스 1회 게이지 감소 | PERFECT 2.5회분 | 4회분 | 5.5회분 |

- 터치·키보드는 입력이 정확하므로 판정 범위에 0.7을 곱합니다.
- 곡 안의 난이도 곡선: 첫 10%는 가장 단순한 패턴, 28%까지 전개, 이후 음악의 에너지가 높은 구간에 촘촘한 패턴, 마지막 6%는 한 단계 낮춥니다. 4마디 구절(A·A·B·A') 단위로 패턴을 반복하고 구절 끝에 홀드 노트로 숨 고르기를 둡니다.
- 점수는 100만 점 만점(정확도 95% + 최대 콤보 5%). 랭크: S+ 99만, S 95만, A 88만, B 78만, C 65만.
- 그루브 게이지는 50%에서 시작해 70% 이상으로 끝나면 클리어이며, 중간 탈락은 없습니다.

## 곡 추가

1. mp3를 `assets/music/`에 넣고 `tools/songs.json`에 항목을 추가합니다(`bpmHint`는 대략적인 템포, 모르면 0).
2. `node tools/bake.mjs .` 를 실행하면 박자를 분석해 `js/songs-data.js`를 다시 만듭니다(Node.js와 ffmpeg 필요).

게임 안의 "내 음악 불러오기"는 같은 분석을 브라우저에서 바로 수행합니다.

## 구성

- `index.html` 화면과 스타일
- `js/main.js` 게임 루프·판정·연출, `gesture.js` 손 인식, `analyzer.js` 박자 분석, `chart.js` 채보 생성과 밸런스, `audio.js` 재생과 효과음
- `tools/synth.py` 기본 수록곡 2곡을 합성한 스크립트(numpy·scipy)

## 에셋 출처

- 이미지(배경, 손 아이콘, 마스코트, 자켓): VARCO로 생성
- 음악 "Arcade Groove Adventure I·II", "Neon City Groove I·II", 환호 효과음: VARCO Sound로 생성(160kbps로 재인코딩)
- 음악 "가위바위 워밍업", "네온 스텝", 타격·UI 효과음: 코드로 직접 합성
- 손 인식: MediaPipe Hand Landmarker (Apache-2.0)
