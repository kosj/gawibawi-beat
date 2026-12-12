"""빠른 손 인식 모델(hand_landmarker_lite.task) 만들기.

MediaPipe 공식 hand_landmarker.task는 zip 안에 두 모델이 들어 있다:
  hand_detector.tflite           손바닥 찾기(손을 놓쳤을 때만 돈다)
  hand_landmarks_detector.tflite 관절 21개(손마다 매 프레임 돈다) — 'full' 크기
관절 모델만 MediaPipe의 'lite' 크기(hand_landmark_lite.tflite, 입력·출력·메타데이터 형식이 같다)로 바꿔 다시 묶는다.
손 하나를 추적할 때 한 장 처리 시간이 CPU에서 약 30ms → 15~21ms로 준다(tools 측정, README 참고).
lite 모델은 mediapipe 0.10.18 파이썬 패키지(mediapipe/modules/hand_landmark/)에 들어 있다. 둘 다 Apache 2.0.

사용법: python3 tools/build_lite_task.py [출력=assets/models/hand_landmarker_lite.task]
"""
import io, os, subprocess, sys, tempfile, urllib.request, zipfile, glob

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'assets', 'models', 'hand_landmarker_lite.task')
TASK_URL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task'

with tempfile.TemporaryDirectory() as tmp:
    task = urllib.request.urlopen(TASK_URL).read()
    detector = zipfile.ZipFile(io.BytesIO(task)).read('hand_detector.tflite')
    subprocess.run([sys.executable, '-m', 'pip', 'download', 'mediapipe==0.10.18', '--no-deps', '--only-binary=:all:',
                    '--python-version', '3.11', '--platform', 'manylinux_2_17_x86_64', '-d', tmp, '-q'], check=True)
    whl = glob.glob(os.path.join(tmp, 'mediapipe-0.10.18-*.whl'))[0]
    lite = zipfile.ZipFile(whl).read('mediapipe/modules/hand_landmark/hand_landmark_lite.tflite')

os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
# 공식 파일처럼 압축하지 않고(Stored) 묶는다
with zipfile.ZipFile(OUT, 'w', compression=zipfile.ZIP_STORED) as z:
    for name, data in (('hand_detector.tflite', detector), ('hand_landmarks_detector.tflite', lite)):
        info = zipfile.ZipInfo(name, date_time=(2023, 4, 26, 0, 0, 0)); info.external_attr = 0o644 << 16
        z.writestr(info, data)
print(OUT, os.path.getsize(OUT), 'bytes')
