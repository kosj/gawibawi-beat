# Third-party notices — Gawibawi Beat!

This file lists everything in the game that was not written for it, and the terms each part is used under.
(한국어 요약은 아래쪽에 있습니다.)

## Libraries and models

| Part | Where it comes from | License |
|---|---|---|
| MediaPipe Tasks Vision 0.10.14 (`@mediapipe/tasks-vision`: JS bundle + WebAssembly) | jsDelivr CDN, at run time | Apache License 2.0 — https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE |
| Hand Landmarker model, Precise (`hand_landmarker.task`, float16) | storage.googleapis.com (Google), at run time, only when “Precise” is chosen | Apache License 2.0 (MediaPipe model card) |
| Hand Landmarker model, Fast (`assets/models/hand_landmarker_lite.task`, **bundled, modified**) | Built by `tools/build_lite_task.py` from MediaPipe files: `hand_detector.tflite` from the official `hand_landmarker.task` above, plus `hand_landmark_lite.tflite` from the `mediapipe` 0.10.18 Python package (`mediapipe/modules/hand_landmark/`) | Apache License 2.0 — full text in `assets/models/LICENSE.txt` |

Change notice for the bundled Fast model (Apache 2.0 §4b): the landmark model inside the official `hand_landmarker.task` was replaced with MediaPipe's own lite landmark model, and the two files were zipped again. The model files themselves are unchanged.
The library and the Precise model are fetched by the player's browser from the URLs above; this repository does not copy or modify them.
If you self-host them (see `window.RPB_MEDIAPIPE` in the README), keep the Apache 2.0 license text with the copies.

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
| Images in `assets/img/` (stage background, hand icons and mascot in the `sprites.webp` sheet, song jackets, self-test photo) and the itch.io cover/banner art | VARCO (image generation) |
| Music: "Arcade Groove Adventure I & II", "Neon City Groove I & II" (`assets/music/arcade_*`, `neon_city_*`) | VARCO Sound (music generation) |
| Crowd cheer (`assets/sfx/cheer.mp3`, re-encoded from the generated WAV) | VARCO Sound (sound effects) |
| Announcer voice lines (`assets/voice/`, if present) | VARCO Sound (text to speech) |

The person in `assets/img/selftest_hands.jpg` is AI-generated, not a real person.
Commercial use: NC AI (VARCO) confirmed to the developer in December 2026 that these assets may be used commercially in this game. If you reuse them elsewhere, check VARCO's Terms of Use and your own plan.

## Made for this game

- All JavaScript, HTML and CSS
- Music "Rock-Paper Warm-up" and "Neon Step" (synthesized by `tools/synth.py`)
- Hit, UI and fanfare sounds (synthesized at run time with the Web Audio API)

---

### 한국어 요약

- **MediaPipe**(손 인식 라이브러리·모델): Apache License 2.0. 라이브러리와 '정밀' 모델은 게임이 실행될 때 jsDelivr·Google 서버에서 받아옵니다.
  기본으로 쓰는 '빠른' 모델(`assets/models/hand_landmarker_lite.task`)은 이 저장소에 들어 있습니다: 공식 모델 묶음에서 관절 모델만 MediaPipe의 lite 관절 모델로 바꿔 다시 묶은 것입니다(모델 파일 자체는 그대로, `tools/build_lite_task.py`). 라이선스 전문은 `assets/models/LICENSE.txt`.
- **글꼴** Jua·Black Han Sans·Russo One: SIL OFL 1.1. Russo One은 예약 글꼴 이름("Russo")이 있어 원본 TTF를 그대로 넣었습니다.
- **VARCO 생성물**(이미지, VARCO 음원 4곡, 환호성, 아나운서 음성이 있으면 그것까지): 2026년 12월 NC AI(VARCO)에 이 게임에서 상업적으로 써도 된다는 확인을 받았습니다. 다른 곳에 다시 쓸 때는 VARCO 이용약관과 자기 요금제를 확인하세요.
- 코드, 자작 음악 2곡, 합성 효과음은 이 게임을 위해 만들었습니다.
