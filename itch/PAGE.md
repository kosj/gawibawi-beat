# itch.io 페이지 설정 안내 — 가위바위비트!

이 폴더에는 itch.io 프로젝트 페이지에 올릴 이미지와 문구가 들어 있습니다.
게임 파일(zip)은 저장소 루트에서 `python3 tools/build_itch.py` 로 만들며, 결과물은 `dist/gawibawi-beat-itch.zip` 입니다.

| 파일 | 용도 |
|---|---|
| `cover_630x500.png` | 표지(Cover image) — itch 권장 크기 630×500 |
| `banner_960x300.png` | 페이지 상단 배너(Edit theme → Banner) |
| `screenshots/*.jpg` | 스크린샷 6장(실제 게임 화면, 터치·키보드 모드) |

---

## 1. 새 프로젝트 만들기 (Dashboard → Create new project)

| 항목 | 입력값 |
|---|---|
| Title | 가위바위비트! (영문 병기 원하면 `Gawibawi Beat!`) |
| Project URL | `gawibawi-beat` |
| Short description or tagline | 웹캠 앞에서 가위·바위·보로 박자를 맞추는 리듬 게임 |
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
| Mobile friendly | **체크**, Orientation은 Default | 세로 폰(한 손 모드)과 가로 모두 지원 |
| Automatically start on page load | **해제** | 소리는 사용자가 누른 뒤에만 나올 수 있음 |
| Fullscreen button | **체크** | 게임 안에 전체 화면 버튼이 없음 |
| Enable scrollbars | 해제 | |
| SharedArrayBuffer support | 해제 | 사용하지 않음 |

### 카메라에 대해

itch.io는 게임을 iframe 안에 띄웁니다. 브라우저나 itch 설정에 따라 iframe 안에서 카메라가 막힐 수 있습니다.
그 경우 게임이 자동으로 알아채고 **"새 탭에서 열기"** 버튼을 보여 줍니다. 누르면 게임만 단독으로 열려 카메라 권한을 물을 수 있습니다.
올린 뒤 꼭 한 번 itch 페이지에서 "카메라로 플레이"를 눌러 어느 쪽인지 확인하세요.

## 4. 분류·태그

| 항목 | 입력값 |
|---|---|
| Genre | **Rhythm** |
| Tags (최대 10개) | `rhythm`, `music`, `webcam`, `hand-tracking`, `gesture`, `rock-paper-scissors`, `casual`, `arcade`, `cute`, `korean` |
| Made with | HTML5 |
| Inputs | Keyboard, Mouse, Touchscreen, Webcam |
| Average session | A few minutes |
| Languages | Korean |
| Accessibility | (해당 없음) |

## 5. 생성형 AI 사용 고지 (AI generation disclosure)

**Yes** 를 고르고 아래를 체크합니다.

- **Graphics** — 배경·손 아이콘·마스코트·자켓 이미지(VARCO로 생성)
- **Sound** — 수록곡 4곡과 환호 효과음(VARCO Sound로 생성)
- **Code** — 게임 코드(Claude로 작성)
- **Text & Dialog** — 아래 페이지 설명을 그대로 쓴다면 체크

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

```
가위바위비트!

웹캠 앞에서 손으로 ✊ 바위 · ✌ 가위 · ✋ 보를 만들어 떨어지는 노트의 박자에 맞추는 리듬 게임입니다.
설치 없이 브라우저에서 바로 실행되고, 카메라 영상은 기기 안에서만 처리되며 어디에도 전송되지 않습니다.

■ 플레이 방법
· 카메라 모드: 노트가 판정 링에 닿는 순간 손 모양을 바꾸세요. 타이밍에 따라 PERFECT / GREAT / GOOD!
· 한 손 모드: 폰을 세로로 들면 자동으로 켜집니다. 다른 손으로 연주하세요.
· 양손 모드: 기기를 세워 두고 왼쪽 노트는 왼손, 오른쪽 노트는 오른손으로.
· 터치·키보드 모드: 카메라가 없어도 OK. 왼손 A·S·D / 오른손 J·K·L.

■ 특징
· 수록곡 6곡 × 난이도 3단계(쉬움·보통·어려움)
· 내 음악 파일을 불러오면 박자를 분석해 채보를 자동으로 만들어 줍니다
· 콤보가 쌓일수록 FEVER → SUPER FEVER → MAX FEVER로 화면이 터집니다
· 판정 보정(카메라·터치 따로), 노트 속도, 진동·화면 흔들림 설정

■ 잘 인식되게 하려면
· 밝은 곳에서, 손바닥을 카메라 쪽으로
· 손 전체가 화면에 들어오도록 카메라에서 30cm 이상 떨어지기
· 카메라가 안 켜지면 게임 안의 "새 탭에서 열기"를 눌러 주세요

■ 크레딧
· 이미지: VARCO로 생성
· 음악 「Arcade Groove Adventure I·II」 「Neon City Groove I·II」, 환호 효과음: VARCO Sound로 생성
· 음악 「가위바위 워밍업」 「네온 스텝」, 타격·UI 효과음: 코드로 직접 합성
· 손 인식: MediaPipe Hand Landmarker (Apache License 2.0)
· 글꼴: Jua, Black Han Sans, Russo One (SIL Open Font License 1.1)

────────────────────

Gawibawi Beat! — a webcam rhythm game.
Make rock ✊, scissors ✌ or paper ✋ with your hand right on the beat.
Runs in the browser; camera video is processed on your device and never uploaded.
No camera? Play with touch or keyboard (A·S·D / J·K·L).
```
