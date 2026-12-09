# itch.io 페이지 설정 안내 — Gawibawi Beat! (가위바위비트!)

게임은 **영어가 기본**이고, 타이틀 화면 오른쪽 위 `EN / 한국어` 버튼이나 설정에서 한국어로 바꿀 수 있습니다(선택은 기기에 기억됨).
주소 끝에 `?lang=ko`를 붙이면 처음부터 한국어로 열립니다.

게임 파일(zip)은 저장소 루트에서 `python3 tools/build_itch.py` 로 만들며, 결과물은 `dist/gawibawi-beat-itch.zip` 입니다.

| 파일 | 용도 |
|---|---|
| `cover_630x500.png` | 표지(Cover image) — 영어판, itch 권장 크기 630×500 |
| `banner_960x300.png` | 페이지 상단 배너(Edit theme → Banner) — 영어판 |
| `screenshots/*.jpg` | 스크린샷 6장 — 영어 화면(실제 게임, 터치·키보드 모드) |
| `*_ko.png`, `screenshots_ko/` | 한국어판 표지·배너·스크린샷(필요할 때) |

표지·배너는 `python3 tools/itch_cover.py` 로 다시 만들 수 있습니다.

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
| Pricing | 원하는 대로 (무료면 No payments) |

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

## 6. 이미지

- **Cover image**: `cover_630x500.png`
- **Screenshots**: `screenshots/` 폴더의 jpg 6장(순서대로)
- **Banner**: Edit theme → Banner image → `banner_960x300.png`
- 카메라로 플레이하는 본인 화면을 직접 캡처해 스크린샷 맨 앞에 넣으면 이 게임의 특징이 가장 잘 전달됩니다(지금 스크린샷은 모두 터치·키보드 모드입니다).

### 테마 색 (Edit theme)

| 항목 | 색 |
|---|---|
| Background | `#0b0720` |
| Inner background | `#160c34` |
| Text | `#ffffff` |
| Link | `#35e0ff` |
| Button | `#ff3fa4` |

---

## 7. 페이지 설명 (Description) — 복사해서 붙여 넣기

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
· Build your combo for FEVER → SUPER FEVER → MAX FEVER effects
· Separate timing calibration for camera and touch, note speed, vibration and screen-shake options
· English / 한국어

TIPS FOR TRACKING
· Play in bright light with your palm facing the camera
· Keep your whole hand in view, about 30 cm (1 ft) or more from the camera
· If the camera won't start, press "Open in New Tab" inside the game

CREDITS
· Images: generated with VARCO
· Music "Arcade Groove Adventure I & II", "Neon City Groove I & II", the crowd cheer and announcer voice: generated with VARCO Sound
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
