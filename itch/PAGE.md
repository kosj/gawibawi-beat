# itch.io 페이지 설정 안내 — Gawibawi Beat! (가위바위비트!)

게임은 **영어가 기본**이고, 타이틀 화면 오른쪽 위 `EN / 한국어` 버튼이나 설정에서 한국어로 바꿀 수 있습니다(선택은 기기에 기억됨).
주소 끝에 `?lang=ko`를 붙이면 처음부터 한국어로 열립니다.

게임 파일(zip)은 저장소 루트에서 `python3 tools/build_itch.py` 로 만들며, 결과물은 `dist/gawibawi-beat-itch.zip` 입니다.

| 파일 | 올리는 곳 | 비고 |
|---|---|---|
| `cover_630x500.gif` | Edit game → **Cover image**(움직이는 표지) | 2초 반복 GIF, 2.1MB(3MB 제한 안). 목록에서는 마우스를 올리면 움직인다. `python3 tools/itch_cover_gif.py`로 다시 만듦 |
| `cover_1260x1000.png` | 정지 표지를 쓸 때 Cover image | 권장 630×500의 2배(같은 비율, 고해상도 화면에서 선명). 작은 판 `cover_630x500.png`도 있음 |
| `screenshots/00_gameplay.gif` | Edit game → **Screenshots** 맨 앞 | 4초 플레이 움짤(480px, 2.5MB — 스크린샷 3MB 제한 안) |
| `screenshots/01~07*.jpg` | Edit game → **Screenshots** | 최신 버전 실제 화면(타이틀·곡 선택·PERFECT 연속·50콤보·ALL PERFECT·결과·폰 세로) |
| `banner_1920x600.png` | Edit theme → **Banner** | 페이지 맨 위 로고(제목 대신 표시). 표시 폭 최대 960~1200px의 2배. 작은 판 `banner_960x300.png` |
| `page_bg_1920x1080.jpg` | Edit theme → **Background** | 본문 칸 양옆·위로 보이는 무대. 아래로 갈수록 배경색에 녹아듦 |
| `embed_bg_960x600.jpg` | Edit theme → **Embed BG**(게임 실행 전 화면) | 임베드 크기(960×600)와 똑같이 — 원래 크기로 깔리므로 더 크면 화면 밖으로 넘친다. 가운데(실행 버튼 자리)는 비워 둠 |
| `*_ko.*`, `screenshots_ko/` | 한국어 페이지를 따로 만들 때 | |

그림은 `python3 tools/itch_cover.py`(표지·배너·배경), 스크린샷은 자동 연주로 찍었습니다(`?auto=1`).

---

## 1. 새 프로젝트 만들기 (Dashboard → Create new project)

| 항목 | 입력값 |
|---|---|
| Title | `Gawibawi Beat!` |
| Project URL | `gawibawi-beat` |
| Short description or tagline | `Hit the beat with rock, paper, scissors — a webcam rhythm game` |
| Classification | Games |
| Kind of project | **HTML** |
| Release status | Released (또는 In development) |
| Pricing | **No payments**(VARCO 생성물의 상업적 이용 권리를 확인하기 전까지). 확인 뒤에는 **Donate**, 제안 금액 $2 |

## 2. 파일 올리기 (Uploads)

1. **Upload files** → `gawibawi-beat-itch.zip` 선택
2. 올린 파일 옆 **This file will be played in the browser** 체크

## 3. 임베드 설정 (Embed options)

| 항목 | 권장값 | 이유 |
|---|---|---|
| Embed in page / Click to launch in fullscreen | **Embed in page** | 페이지 안에서 바로 실행 |
| Viewport dimensions | **960 × 600** | 화면 크기에 맞춰 배치가 바뀌는 게임이라 어떤 크기든 동작 |
| Mobile friendly | **체크**, Orientation은 **Default** | 세로 폰(한 손 모드)과 가로 모두 지원. **Landscape를 고르면 실행할 때 폰이 가로로 강제 전환됩니다.** 세로로 고정하려면 Portrait |
| Automatically start on page load | **해제** | 소리는 사용자가 누른 뒤에만 나올 수 있음 |
| Fullscreen button | **체크** | 게임 안에 전체 화면 버튼이 없음 |
| Enable scrollbars | 해제 | |
| SharedArrayBuffer support | 해제 | 사용하지 않음 |

### 카메라에 대해

itch.io는 게임을 iframe 안에 띄웁니다. 브라우저나 itch 설정에 따라 iframe 안에서 카메라가 막힐 수 있습니다.
그 경우 게임이 자동으로 알아채고 **Open in New Tab** 버튼을 보여 줍니다. 누르면 게임만 단독으로 열려 카메라 권한을 물을 수 있습니다.
올린 뒤 꼭 한 번 itch 페이지에서 **Play with Camera**를 눌러 어느 쪽인지 확인하세요.

## 4. 분류·태그

| 항목 | 입력값 |
|---|---|
| Genre | **Rhythm** |
| Tags (최대 10개) | `rhythm`, `music`, `webcam`, `hand-tracking`, `gesture`, `rock-paper-scissors`, `casual`, `arcade`, `cute`, `mobile` |
| Made with | HTML5 |
| Inputs | Keyboard, Mouse, Touchscreen, Webcam |
| Average session | A few minutes |
| Languages | **English**, Korean |

## 5. 생성형 AI 사용 고지 (AI generation disclosure)

**Yes** 를 고르고 아래를 체크합니다.

- **Graphics** — 배경·손 아이콘·마스코트·자켓 이미지(VARCO로 생성)
- **Sound** — 수록곡 4곡과 환호 효과음(VARCO Sound로 생성)
- **Code** — 게임 코드(Claude로 작성)
- **Text & Dialog** — 아래 페이지 설명·게임 안 영어 문구를 그대로 쓴다면 체크

## 6. 이미지 (Edit game)

- **Cover image**: `cover_630x500.gif`(움직이는 표지) 또는 `cover_1260x1000.png`(정지)
- **Screenshots**(순서대로): `00_gameplay.gif` → `03_perfect_streak.jpg` → `04_super_fever.jpg` → `06_result.jpg` → `07_mobile.jpg` → `02_select.jpg` → `01_title.jpg` → `05_all_perfect.jpg`
  (처음 2~3장이 가장 많이 보이므로 움직이는 장면·연출부터)
- 카메라로 플레이하는 본인 화면을 직접 찍어 맨 앞에 넣으면 이 게임의 특징이 가장 잘 전달됩니다(지금 스크린샷은 모두 터치·키보드 모드).

## 7. 테마 (게임 페이지에서 **Edit theme**)

게임 화면과 같은 밤 무대·네온 색으로 맞췄습니다.

**Layout**

| 항목 | 값 |
|---|---|
| Screenshots | **Sidebar**(오른쪽 칸에 스크린샷). Auto는 게임이 페이지에 들어가 있으면 Hidden이 되어 스크린샷이 안 보인다 |

**Colors**

| 항목 | 값 | 쓰임 |
|---|---|---|
| BG (페이지 배경) | `#0b0720` | 게임 바깥 배경과 같은 밤색 |
| BG2 (본문 칸) | `#160c34` | 게임 패널색 |
| BG2 Alpha(More options) | **92%** | 배경 무대가 살짝 비침 |
| Text | `#ece6ff` | 순백보다 눈이 덜 부심 |
| Link | `#35e0ff` | 게임의 '보' 색(하늘) |
| Buttons | `#ff3fa4` (버튼 글자 흰색) | 게임의 시작 버튼 분홍 |
| Headers | `#ffd23f` | 콤보·PERFECT 금색 |

**Fonts**(Google Fonts에서 고름)

| 항목 | 값 |
|---|---|
| Headers | **Russo One**(게임 숫자·제목 글꼴) |
| Body | **Jua**(게임 UI 글꼴, 한국어도 지원) |
| Font size | 기본(가독성이 나쁘면 한 단계 크게) |

**Images**

| 항목 | 파일 | 설정 |
|---|---|---|
| Banner | `banner_1920x600.png` | Align **Center** |
| Background | `page_bg_1920x1080.jpg` | Repeat **No repeat**, Align **Center**(위쪽 기준이 있으면 Top), **Fixed** 체크, 크기 옵션이 있으면 **Cover** |
| Embed BG | `embed_bg_960x600.jpg` | 게임 실행 전 화면 배경(임베드 크기를 바꾸면 그림도 같은 크기로: `python3 tools/itch_cover.py`) |

**Other**: 그림자 옵션이 보이면 **Glow**(분홍)나 Outline 중 취향대로. 저장 전 오른쪽 위 미리보기로 폰 폭에서도 확인하세요.

---

## 8. 페이지 설명 (Description) — 복사해서 붙여 넣기

영어가 먼저, 한국어가 아래에 오도록 했습니다. 한국어가 필요 없으면 구분선 아래를 지우세요.

```
GAWIBAWI BEAT!
Rock ✊ · Scissors ✌ · Paper ✋ — on the beat.

A rhythm game you play with your hands in front of your webcam.
Notes fall to the music; make the matching hand shape right as each one hits the ring.
It runs right in your browser — no install. Camera video is processed on your device and never uploaded.

HOW TO PLAY
· Camera mode: switch your hand shape the moment a note reaches the ring. PERFECT / GREAT / GOOD depending on timing!
· One-hand mode: turns on automatically when you hold your phone upright. Play with your other hand.
· Two-hand mode: prop up your device. Left notes = left hand, right notes = right hand.
· Touch / keyboard mode: no camera needed. Left hand A·S·D, right hand J·K·L.

FEATURES
· 6 songs × 3 difficulties (Easy / Normal / Hard)
· Load your own music file — the beat is analyzed and a chart is generated automatically
· Build your combo for FEVER → SUPER FEVER → MAX FEVER effects, chain PERFECTs for EXCELLENT → UNSTOPPABLE
· Live rank while you play, ALL PERFECT / FULL COMBO / NEW RECORD on the result screen
· Song previews on the select screen, keyboard menu controls
· Separate timing calibration for camera and touch, note speed, vibration and screen-shake options
· English / 한국어

TIPS FOR TRACKING
· Play in bright light with your palm facing the camera
· Keep your whole hand in view, about 30 cm (1 ft) or more from the camera
· If the camera won't start, press "Open in New Tab" inside the game

CREDITS
· Images: generated with VARCO
· Music "Arcade Groove Adventure I & II", "Neon City Groove I & II", and the crowd cheer: generated with VARCO Sound
· Music "Rock-Paper Warm-up", "Neon Step", hit and UI sounds: synthesized in code
· Hand tracking: MediaPipe Hand Landmarker (Apache License 2.0)
· Fonts: Jua, Black Han Sans, Russo One (SIL Open Font License 1.1)
· Full license list: THIRD_PARTY_NOTICES.md (included in the download)

────────────────────

가위바위비트! — 웹캠 앞에서 손으로 ✊ 바위 · ✌ 가위 · ✋ 보를 만들어 박자를 맞추는 리듬 게임입니다.
설치 없이 브라우저에서 바로 실행되고, 카메라 영상은 기기 안에서만 처리되며 어디에도 전송되지 않습니다.
카메라가 없어도 터치·키보드(왼손 A·S·D / 오른손 J·K·L)로 즐길 수 있습니다.
타이틀 화면 오른쪽 위에서 한국어로 바꿀 수 있습니다.
```
