# Third-party notices — Gawibawi Beat!

This file lists everything in the game that was not written for it, and the terms each part is used under.
(한국어 요약은 아래쪽에 있습니다.)

## Libraries and models (loaded at run time, not bundled)

| Part | Where it comes from | License |
|---|---|---|
| MediaPipe Tasks Vision 0.10.14 (`@mediapipe/tasks-vision`: JS bundle + WebAssembly) | jsDelivr CDN | Apache License 2.0 — https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE |
| Hand Landmarker model (`hand_landmarker.task`, float16) | storage.googleapis.com (Google) | Apache License 2.0 (MediaPipe model card) |

These files are fetched by the player's browser from the URLs above; this repository does not copy or modify them.
If you self-host them (see `window.RPB_MEDIAPIPE` in the README), keep the Apache 2.0 license text and NOTICE with the copies.

## Fonts (bundled in `assets/fonts/`)

| Font | Author | License | File |
|---|---|---|---|
| Jua | The Jua Project Authors (Woowahan Brothers) | SIL Open Font License 1.1 | `full/jua.woff` (original TTF repackaged as WOFF) and `jua.woff` (subset to the characters the game shows, made by `tools/subset_fonts.py`). No Reserved Font Name, so modified versions may keep the name |
| Black Han Sans | The Black Han Sans Project Authors (Zess Type) | SIL Open Font License 1.1 | `full/black-han-sans.woff` and `black-han-sans.woff` (same as above) |
| Russo One | Jovanny Lemonad | SIL Open Font License 1.1, Reserved Font Name "Russo" | `RussoOne-Regular.ttf` (original file, unmodified) |

Full license text: `assets/fonts/OFL.txt`. The fonts are not sold on their own.

## AI-generated assets (NC AI VARCO)

| Asset | Tool |
|---|---|
| Images in `assets/img/` (stage background, hand icons, mascot, song jackets, self-test photo) and the itch.io cover/banner art | VARCO (image generation) |
| Music: "Arcade Groove Adventure I & II", "Neon City Groove I & II" (`assets/music/arcade_*`, `neon_city_*`) | VARCO Sound (music generation) |
| Crowd cheer (`assets/sfx/cheer.mp3`, re-encoded from the generated WAV) | VARCO Sound (sound effects) |
| Announcer voice lines (`assets/voice/`, if present) | VARCO Sound (text to speech) |

The person in `assets/img/selftest_hands.jpg` is AI-generated, not a real person.
Commercial use of VARCO output depends on the VARCO plan it was made with (see VARCO's FAQ and Terms of Use); check your plan before selling the game or using these assets commercially.

## Made for this game

- All JavaScript, HTML and CSS
- Music "Rock-Paper Warm-up" and "Neon Step" (synthesized by `tools/synth.py`)
- Hit, UI and fanfare sounds (synthesized at run time with the Web Audio API)

---

### 한국어 요약

- **MediaPipe**(손 인식 라이브러리·모델): Apache License 2.0. 게임이 실행될 때 jsDelivr·Google 서버에서 받아오며, 이 저장소에 복사하거나 고치지 않았습니다.
- **글꼴** Jua·Black Han Sans·Russo One: SIL OFL 1.1. Russo One은 예약 글꼴 이름("Russo")이 있어 원본 TTF를 그대로 넣었습니다.
- **VARCO 생성물**(이미지, VARCO 음원 4곡, 환호성, 아나운서 음성): 상업적 이용 가능 여부는 생성할 때 쓴 VARCO 요금제에 따릅니다. 판매·상업 이용 전에 요금제 권리를 확인하세요.
- 코드, 자작 음악 2곡, 합성 효과음은 이 게임을 위해 만들었습니다.
