// 언어: 영어가 기본, 한국어는 전환해서 쓴다.
// 화면 문구는 HTML의 data-i18n 속성(키)과 이 사전으로 바꾼다.
//   data-i18n="key"       → textContent
//   data-i18n-html="key"  → innerHTML (사전에 든 <b> 같은 태그만, 사용자 입력은 넣지 않는다)
//   data-i18n-alt / data-i18n-aria="key" → alt / aria-label

const STR = {
  en: {
    'doc.title': 'Gawibawi Beat! — Rock Paper Scissors Rhythm Game',
    'logo': 'Gawibawi <b>Beat!</b>',
    'title.sub': 'Webcam rhythm game — hit the beat with rock, paper, scissors',
    'title.cam': '📷 Play with Camera',
    'title.touch': '👆 Play with Touch / Keys',
    'title.settings': '⚙ Settings & Calibration',
    'title.note': 'Camera video is processed on your device and never sent anywhere.',
    'alt.rock': 'Rock', 'alt.scissors': 'Scissors', 'alt.paper': 'Paper', 'alt.mascot': 'Mascot',
    'g.R': 'Rock', 'g.S': 'Scissors', 'g.P': 'Paper',
    'newtab.open': '↗ Open in New Tab',
    'newtab.hint': 'If it doesn’t open, copy this address into your browser',
    'newtab.copy': 'Copy address', 'newtab.copied': 'Copied', 'newtab.hold': 'Long-press to copy',

    'cam.title': 'Camera Setup',
    'cam.step.camera': 'Get camera permission',
    'cam.step.library': 'Download hand tracking library',
    'cam.step.model': 'Download hand tracking model (~8 MB)',
    'cam.step.check': 'Check tracking on this device',
    'cam.retry': 'Try Again',
    'cam.msg.camera': 'When your browser asks for the camera, tap <b>Allow</b>.',
    'cam.msg.ready': 'All set!',
    'cam.msg.check': 'Checking that hand tracking works on this device…',
    'cam.msg.download': 'Downloading (first time only). One moment…',
    'cam.fail': 'Couldn’t start the camera.',
    'cam.help.embedded': 'This page is embedded inside another page, so the browser blocks the camera (no permission prompt appears). Tap <b>Open in New Tab</b> to open the game on its own and use the camera.',
    'cam.help.framedDenied': 'Camera access was denied, or the browser blocked it because the game is embedded in another page. Try <b>Open in New Tab</b>. If that still fails, set Camera to “Allow” in the site settings next to the address bar.',
    'cam.help.insecure': 'The camera only works on <b>https://</b> addresses (or localhost). This page is {origin}.',
    'cam.help.unsupported': 'This browser can’t use the camera. If you opened this inside a messenger or social app, choose <b>Open in Chrome / Safari</b>.',
    'cam.help.NotAllowedError': 'Camera access is <b>blocked</b>. If no prompt appeared, you blocked it before or the camera is turned off for this browser in your device settings. Set Camera to “Allow” in the site settings next to the address bar, then try again.',
    'cam.help.NotFoundError': 'No camera found. Check that your device has a camera or that an external one is connected.',
    'cam.help.NotReadableError': 'The camera won’t turn on. Check whether <b>another app (e.g. a video call) is using it</b>.',
    'cam.help.library': 'Couldn’t download the hand tracking library (cdn.jsdelivr.net). Check your connection or ad blocker.',
    'cam.help.model': 'Couldn’t download or start the hand tracking model (storage.googleapis.com). Check your connection and try again.',
    'chip.stalled': '● Camera feed stopped',
    'chip.on': '● Camera on · {fps}fps · ',
    'chip.clipped': 'Hand cut off — move back',
    'chip.hands': '{n} hands tracked',
    'chip.hand1': '1 hand tracked',
    'chip.none': 'No hands seen',
    'ready.stalled': 'No camera feed is coming in.',
    'ready.none': 'Show your whole hand to the camera',
    'ready.clipped': 'Your hand is cut off at the edge. Move a little farther from the camera',
    'ready.one': 'Detected: {g}',
    'ready.two': 'Left: {l} · Right: {r}',

    'select.title': 'Select a Song',
    'hands.aria': 'Play style',
    'hands.one': '🖐 One Hand<i>holding phone</i>',
    'hands.two': '🙌 Two Hands<i>device propped up</i>',
    'select.back': '← Title',
    'select.go': 'Start!',
    'diff.easy': '', 'diff.normal': '', 'diff.hard': '', // 영어는 EASY/NORMAL/HARD 표기와 겹쳐서 비운다
    'diff.notes': '{n} notes',
    'best.rec': 'Best  {score} · {rank} · Max combo {combo}',
    'best.pick': 'Tap the card to choose a music file',
    'best.none': 'No record yet',
    'song.custom.title': 'Load Your Own Music',
    'song.custom.artist': 'Pick a music file and a chart is made automatically',
    'song.custom.mine': 'Your music · auto-generated chart',
    'toast.loadFail': 'Couldn’t load the song: {msg}',
    'toast.loadFail2': 'Couldn’t load the song.',
    'toast.loading': 'Loading song…',
    'toast.analyzing': 'Analyzing the beat…',
    'toast.weakBeat': 'Hard to find a beat in this song. Tracks with a clear beat work best.',
    'toast.badFile': 'This file can’t be played.',

    'ready.check': 'Check Your Moves',
    'ready.camTitle': 'Can we see your hand? Try each move',
    'ready.touchTitle': 'Tap each card to try it',
    'ready.tipOne': 'One-hand mode. Face your palm to the camera and keep your whole hand in view — about 30 cm (1 ft) or more from the camera. Brighter light works better. ',
    'ready.tipTwo': 'Two-hand mode. Prop up your device, step back about an arm’s length and raise both hands on either side. ',
    'ready.tipFree': 'On Easy, either hand counts. ',
    'ready.tipLanes': 'Left notes = left hand, right notes = right hand. ',
    'ready.tipStart': 'Hold Paper (✋) for 1 second to start.',
    'ready.tipTouch': 'In game, play with the buttons at the bottom or the keyboard (left A·S·D / right J·K·L). ',
    'ready.tipTouchFree': 'Either side counts.',
    'ready.tipTouchLanes': 'Left notes = left buttons, right notes = right buttons.',
    'ready.back': '← Songs',
    'ready.go': 'Start Now',
    'pause.aria': 'Pause',
    'pause.title': 'Paused',
    'pause.resume': 'Resume',
    'pause.retry': 'Restart',
    'pause.quit': 'Back to Songs',

    'res.fc': 'FULL COMBO!!', 'res.clear': 'STAGE CLEAR', 'res.fail': 'STAGE FAILED',
    'res.one': ' · One hand',
    'res.ap': 'ALL PERFECT!!!', 'res.newrec': 'NEW RECORD', 'res.prev': 'Best {d}',
    'fx.pstreak': '{n} PERFECTS IN A ROW',
    'fx.rankup': 'RANK UP!',
    'set.voice': 'Announcer voice',
    'set.credits': 'Credits & Licenses',
    'set.creditsBody': 'Game code &amp; chiptune music: made for this game.<br>Hand tracking: <a href="https://github.com/google-ai-edge/mediapipe" target="_blank" rel="noopener">MediaPipe</a> (Apache License 2.0), loaded from jsDelivr / Google.<br>Fonts: Jua, Black Han Sans, Russo One — <a href="assets/fonts/OFL.txt" target="_blank">SIL Open Font License 1.1</a>.<br>Images, VARCO tracks, crowd cheer and announcer voice: generated with NC AI VARCO / VARCO Sound (AI-generated).<br>Full list: <a href="THIRD_PARTY_NOTICES.md" target="_blank">THIRD_PARTY_NOTICES.md</a>',
    'res.extra': 'Max combo {combo} · Accuracy {acc}% · Groove {gauge}%',
    'res.timing': ' · Avg timing {ms}ms {dir}',
    'res.apply': 'Apply Timing Fix',
    'res.retry': 'Play Again',
    'res.next': 'Songs',
    'toast.offset': 'Timing offset set to {ms}ms.',

    'set.title': 'Settings',
    'set.offcam': 'Camera timing offset',
    'set.offkey': 'Touch / key timing offset',
    'set.offHelp': 'If you keep getting “Late”, raise the value; if “Early”, lower it. Auto-calibrate sets it for you after 12 moves to a metronome.',
    'set.speed': 'Note speed',
    'set.music': 'Music volume',
    'set.sfx': 'Sound effects volume',
    'set.cam': 'Camera brightness',
    'set.delegate': 'Hand tracking mode',
    'set.delegate.auto': 'Auto (fast)',
    'set.delegate.cpu': 'Compatible (slower, stable)',
    'set.delegateHelp': 'If your hand is never detected, switch the mode to “Compatible”.',
    'set.vib': 'Hit vibration',
    'set.shake': 'Screen shake',
    'set.fps': 'Show FPS',
    'set.vibHelp': 'Vibration only works on supported phones (e.g. Chrome on Android).',
    'set.lang': 'Language',
    'set.calibCam': '📷 Auto-calibrate Camera',
    'set.calibKey': '👆 Auto-calibrate Touch',
    'set.close': 'Close',
    'set.calibDone': 'Calibrated: {d}ms applied (now {now}ms)',
    'set.calibFail': 'Not enough input to calibrate. Try again in time with the metronome.',
    'set.delegateNow': 'Hand tracking mode: {mode}',
    'calib.title': 'Calibration',
    'calib.toast': 'Alternate Rock → Paper on the metronome clicks (starts after 4 beats)',

    'auto.trying': 'No hand detected — trying compatible mode…',
    'auto.ok': 'Switched to compatible mode. Show your whole hand.',
    'auto.fail': 'Couldn’t switch to compatible mode.',
    'auto.hint': 'Still no hand. Try brighter light, palm facing the camera, whole hand in view.',

    'fx.early': 'Early', 'fx.late': 'Late',
    'fx.break': '{n} combo lost',
    'fx.oneOk': 'One hand OK!',
    'fx.anyOk': 'Either hand OK!',
    'fx.left': 'Left', 'fx.right': 'Right',
    'fx.noHand': 'Can’t see your hand — bring it into view!',
    'fx.guide': 'Show your whole hand here',
    'fx.tooBad': 'So close…',
  },

  ko: {
    'doc.title': '가위바위비트!',
    'logo': '가위바위<b>비트!</b>',
    'title.sub': '손동작으로 박자를 잡는 웹캠 리듬 게임',
    'title.cam': '📷 카메라로 플레이',
    'title.touch': '👆 터치·키보드로 플레이',
    'title.settings': '⚙ 설정·판정 보정',
    'title.note': '카메라 영상은 기기 안에서만 처리되고 어디에도 전송되지 않습니다.',
    'alt.rock': '바위', 'alt.scissors': '가위', 'alt.paper': '보', 'alt.mascot': '마스코트',
    'g.R': '바위', 'g.S': '가위', 'g.P': '보',
    'newtab.open': '↗ 새 탭에서 열기',
    'newtab.hint': '열리지 않으면 이 주소를 복사해 브라우저에 붙여 넣으세요',
    'newtab.copy': '주소 복사', 'newtab.copied': '복사됨', 'newtab.hold': '길게 눌러 복사',

    'cam.title': '카메라 준비',
    'cam.step.camera': '카메라 권한 받고 켜기',
    'cam.step.library': '손 인식 프로그램 내려받기',
    'cam.step.model': '손 인식 모델 내려받기 (약 8MB)',
    'cam.step.check': '이 기기에서 인식되는지 확인',
    'cam.retry': '다시 시도',
    'cam.msg.camera': '브라우저가 카메라 사용을 물으면 <b>허용</b>을 눌러 주세요.',
    'cam.msg.ready': '준비 완료!',
    'cam.msg.check': '이 기기에서 손 인식이 되는지 확인하는 중…',
    'cam.msg.download': '처음 한 번만 내려받습니다. 잠시만요…',
    'cam.fail': '카메라를 시작하지 못했습니다.',
    'cam.help.embedded': '이 화면은 다른 페이지 안에 끼워져 있어서 브라우저가 카메라를 막습니다(권한 창도 뜨지 않습니다). <b>새 탭에서 열기</b>를 누르면 게임만 따로 열려 카메라를 쓸 수 있습니다.',
    'cam.help.framedDenied': '카메라 권한을 거부했거나, 게임이 다른 페이지 안에 끼워져 있어 브라우저가 막은 것입니다. <b>새 탭에서 열기</b>로 게임만 따로 열어 보세요. 그래도 안 되면 주소창 왼쪽 사이트 설정에서 카메라를 "허용"으로 바꿔 주세요.',
    'cam.help.insecure': '카메라는 <b>https://</b> 주소(또는 localhost)에서만 켤 수 있습니다. 지금 주소는 {origin} 입니다.',
    'cam.help.unsupported': '이 브라우저에서는 카메라를 쓸 수 없습니다. 메신저·SNS 앱 안에서 열린 화면이라면 <b>Chrome이나 Safari로 열기</b>를 선택해 주세요.',
    'cam.help.NotAllowedError': '카메라 권한이 <b>차단</b>되어 있습니다. 권한 창이 뜨지 않았다면 예전에 차단했거나, 기기 설정에서 이 브라우저의 카메라가 꺼져 있는 것입니다. 주소창 왼쪽의 사이트 설정에서 카메라를 "허용"으로 바꾼 뒤 다시 시도하세요.',
    'cam.help.NotFoundError': '연결된 카메라를 찾지 못했습니다. 카메라가 달린 기기인지, 외장 카메라가 꽂혀 있는지 확인하세요.',
    'cam.help.NotReadableError': '카메라가 켜지지 않습니다. 화상회의 같은 <b>다른 앱이 카메라를 쓰는 중</b>인지 확인하세요.',
    'cam.help.library': '손 인식 프로그램을 내려받지 못했습니다(cdn.jsdelivr.net). 인터넷 연결이나 광고 차단 확장 프로그램을 확인하세요.',
    'cam.help.model': '손 인식 모델을 내려받거나 시작하지 못했습니다(storage.googleapis.com). 인터넷 연결을 확인하고 다시 시도하세요.',
    'chip.stalled': '● 카메라 영상이 멈췄어요',
    'chip.on': '● 카메라 켜짐 · {fps}fps · ',
    'chip.clipped': '손이 잘려요, 조금 멀리',
    'chip.hands': '손 {n}개 인식 중',
    'chip.hand1': '손 1개 인식 중',
    'chip.none': '손이 안 보여요',
    'ready.stalled': '카메라 영상이 들어오지 않습니다.',
    'ready.none': '손 전체가 화면에 보이게 해 주세요',
    'ready.clipped': '손이 화면 밖으로 잘렸어요. 카메라에서 조금 더 멀리 해 주세요',
    'ready.one': '인식된 동작: {g}',
    'ready.two': '왼손: {l} · 오른손: {r}',

    'select.title': '곡 선택',
    'hands.aria': '연주 방식',
    'hands.one': '🖐 한 손<i>폰을 들고</i>',
    'hands.two': '🙌 양손<i>세워 두고</i>',
    'select.back': '← 처음으로',
    'select.go': '시작!',
    'diff.easy': '쉬움', 'diff.normal': '보통', 'diff.hard': '어려움',
    'diff.notes': '노트 {n}',
    'best.rec': '최고 기록  {score}점 · {rank} · 최대 {combo}콤보',
    'best.pick': '카드를 눌러 음악 파일을 고르세요',
    'best.none': '아직 기록이 없습니다',
    'song.custom.title': '내 음악 불러오기',
    'song.custom.artist': '음악 파일을 고르면 채보를 자동으로 만듭니다',
    'song.custom.mine': '내 음악 · 자동 생성 채보',
    'toast.loadFail': '곡을 불러오지 못했습니다: {msg}',
    'toast.loadFail2': '곡을 불러오지 못했습니다.',
    'toast.loading': '곡을 불러오는 중…',
    'toast.analyzing': '박자를 분석하는 중…',
    'toast.weakBeat': '박자를 찾기 어려운 곡입니다. 비트가 뚜렷한 곡을 권합니다.',
    'toast.badFile': '이 파일은 재생할 수 없습니다.',

    'ready.check': '동작 확인',
    'ready.camTitle': '손이 보이나요? 동작을 해 보세요',
    'ready.touchTitle': '카드를 하나씩 눌러 보세요',
    'ready.tipOne': '한 손 모드입니다. 손바닥을 카메라 쪽으로 하고, 손 전체가 화면에 들어오도록 카메라에서 한 뼘 반(30cm) 넘게 떨어뜨려 주세요. 밝은 곳일수록 잘 잡힙니다. ',
    'ready.tipTwo': '양손 모드입니다. 폰을 세워 두고 팔 길이만큼 떨어져 양손을 화면 좌우에 들어 주세요. ',
    'ready.tipFree': '쉬움은 아무 손으로 해도 됩니다. ',
    'ready.tipLanes': '왼쪽 노트는 왼손, 오른쪽 노트는 오른손입니다. ',
    'ready.tipStart': '보(✋)를 1초간 들고 있으면 시작합니다.',
    'ready.tipTouch': '게임에서는 화면 아래 버튼이나 키보드(왼손 A·S·D / 오른손 J·K·L)로 연주합니다. ',
    'ready.tipTouchFree': '어느 쪽 버튼이든 인정됩니다.',
    'ready.tipTouchLanes': '왼쪽 노트는 왼쪽 버튼, 오른쪽 노트는 오른쪽 버튼입니다.',
    'ready.back': '← 곡 선택',
    'ready.go': '바로 시작',
    'pause.aria': '일시정지',
    'pause.title': '일시정지',
    'pause.resume': '계속하기',
    'pause.retry': '처음부터 다시',
    'pause.quit': '곡 선택으로',

    'res.fc': 'FULL COMBO!!', 'res.clear': 'STAGE CLEAR', 'res.fail': 'STAGE FAILED',
    'res.one': ' · 한 손',
    'res.ap': 'ALL PERFECT!!!', 'res.newrec': '신기록', 'res.prev': '이전 최고 {d}',
    'fx.pstreak': '{n}연속 PERFECT',
    'fx.rankup': 'RANK UP!',
    'set.voice': '아나운서 음성',
    'set.credits': '만든 이 · 라이선스',
    'set.creditsBody': '게임 코드·칩튠 음악: 이 게임을 위해 제작.<br>손 인식: <a href="https://github.com/google-ai-edge/mediapipe" target="_blank" rel="noopener">MediaPipe</a> (Apache License 2.0), jsDelivr·Google에서 불러옴.<br>글꼴: Jua, Black Han Sans, Russo One — <a href="assets/fonts/OFL.txt" target="_blank">SIL Open Font License 1.1</a>.<br>이미지·VARCO 음원·환호성·아나운서 음성: NC AI VARCO / VARCO Sound로 생성(AI 생성물).<br>전체 목록: <a href="THIRD_PARTY_NOTICES.md" target="_blank">THIRD_PARTY_NOTICES.md</a>',
    'res.extra': '최대 {combo}콤보 · 정확도 {acc}% · 그루브 게이지 {gauge}%',
    'res.timing': ' · 타이밍 평균 {ms}ms {dir}',
    'res.apply': '판정 보정 적용',
    'res.retry': '다시 하기',
    'res.next': '곡 선택',
    'toast.offset': '판정 보정을 {ms}ms로 맞췄습니다.',

    'set.title': '설정',
    'set.offcam': '카메라 판정 보정',
    'set.offkey': '터치·키보드 판정 보정',
    'set.offHelp': '판정이 계속 "느림"으로 나오면 값을 올리고, "빠름"이면 내리세요. 자동 보정은 메트로놈에 맞춰 12번 동작하면 값을 알아서 맞춥니다.',
    'set.speed': '노트 속도',
    'set.music': '음악 음량',
    'set.sfx': '효과음 음량',
    'set.cam': '카메라 영상 밝기',
    'set.delegate': '손 인식 처리 방식',
    'set.delegate.auto': '자동 (빠름)',
    'set.delegate.cpu': '호환 (느리지만 안정적)',
    'set.delegateHelp': '손이 전혀 안 잡히면 처리 방식을 "호환"으로 바꿔 보세요.',
    'set.vib': '타격 진동',
    'set.shake': '화면 흔들림',
    'set.fps': 'FPS 표시',
    'set.vibHelp': '진동은 지원하는 폰(안드로이드 Chrome 등)에서만 동작합니다.',
    'set.lang': '언어',
    'set.calibCam': '📷 카메라 자동 보정',
    'set.calibKey': '👆 터치 자동 보정',
    'set.close': '닫기',
    'set.calibDone': '보정 완료: {d}ms 적용 (현재 {now}ms)',
    'set.calibFail': '입력이 부족해 보정하지 못했습니다. 메트로놈에 맞춰 다시 해 보세요.',
    'set.delegateNow': '손 인식 처리 방식: {mode}',
    'calib.title': '판정 보정',
    'calib.toast': '메트로놈 소리에 맞춰 바위 → 보를 번갈아 하세요 (4박 뒤 시작)',

    'auto.trying': '손이 잡히지 않아 호환 방식으로 바꿔 봅니다…',
    'auto.ok': '호환 방식으로 바꿨습니다. 손 전체를 화면에 보여 주세요.',
    'auto.fail': '호환 방식 전환에 실패했습니다.',
    'auto.hint': '손이 계속 안 잡혀요. 밝은 곳에서, 손바닥을 카메라 쪽으로, 손 전체가 화면에 들어오게 해 보세요.',

    'fx.early': '빠름', 'fx.late': '느림',
    'fx.break': '{n}콤보에서 끊김',
    'fx.oneOk': '한 손으로 OK!',
    'fx.anyOk': '아무 손이나 OK!',
    'fx.left': '왼손', 'fx.right': '오른손',
    'fx.noHand': '손이 보이지 않아요 — 화면 안으로!',
    'fx.guide': '손 전체가 이 안에 보이게',
    'fx.tooBad': '아쉬워요…',
  },
};

export const LANGS = [['en', 'English'], ['ko', '한국어']];
const KEY = 'rpb.lang';
let lang = 'en';
try {
  const q = new URLSearchParams(location.search).get('lang');
  const saved = localStorage.getItem(KEY);
  if (q && STR[q]) lang = q; else if (saved && STR[saved]) lang = saved;
} catch (e) {}

export const getLang = () => lang;
export function setLang(l) {
  if (!STR[l]) return;
  lang = l;
  try { localStorage.setItem(KEY, l); } catch (e) {}
  applyDom();
}

// t('key', {name: value}) — 없는 키는 영어 → 키 이름 순으로 대신 쓴다
export function t(key, vars) {
  let s = STR[lang][key] ?? STR.en[key] ?? key;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  return s;
}
// 키 하나의 모든 언어 값 {en, ko} — 언어를 바꿔도 따라 바뀌어야 하는 데이터(곡 제목 등)에 쓴다
export const both = (key) => Object.fromEntries(Object.keys(STR).map((l) => [l, STR[l][key] ?? STR.en[key]]));
// {en, ko} 객체(곡 제목 등)를 현재 언어로. 문자열은 그대로
export function loc(v) {
  if (v && typeof v === 'object') return v[lang] ?? v.en ?? Object.values(v)[0];
  return v;
}

export function applyDom(root = document) {
  document.documentElement.lang = lang;
  document.title = t('doc.title');
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-html]').forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
  root.querySelectorAll('[data-i18n-alt]').forEach((el) => { el.alt = t(el.dataset.i18nAlt); });
  root.querySelectorAll('[data-i18n-aria]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAria)); });
}
