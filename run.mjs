// The same bootstrap runs under npm on Windows, macOS and Linux.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const windows = process.platform === 'win32'
const npm = [process.execPath, process.env.npm_execpath]
const testing = process.argv.includes('--test')
const environment = { ...process.env, PYTHONUTF8: '1' }

function run([executable, ...base], args, quiet = false) {
  const result = spawnSync(executable, [...base, ...args], {
    env: environment,
    stdio: quiet ? 'ignore' : 'inherit',
  })
  if (!quiet && result.status !== 0) {
    if (result.error) console.error(result.error.message)
    process.exit(result.status ?? 1)
  }
  return result.status === 0
}

function newest(path) {
  if (!existsSync(path)) return 0
  const stat = statSync(path)
  return stat.isDirectory()
    ? Math.max(stat.mtimeMs, ...readdirSync(path).map((f) => newest(join(path, f))))
    : stat.mtimeMs
}

function python() {
  const venv = windows ? '.venv-rehearsal/Scripts/python.exe' : '.venv-rehearsal/bin/python'
  const candidates = [
    [venv],
    ...(windows
      ? [
          ['py', '-3.12'],
          ['py', '-3.11'],
        ]
      : []),
    ['python3.12'],
    ['python3.11'],
    ['python3'],
    ['python'],
  ]
  const py = candidates.find((p) =>
    run(p, ['-c', 'import sys; sys.exit(sys.version_info < (3,11))'], true),
  )
  if (!py) {
    console.error('Python 3.11 이상이 필요합니다. Python 3.12를 설치하고 새 터미널에서 다시 실행하세요.')
    process.exit(1)
  }
  // An existing complete environment is usable as-is. Only install into our own virtual environment.
  const ready = run(
    py,
    [
      '-c',
      [
        'from importlib.util import find_spec',
        'from fastapi import FastAPI',
        'from pydantic import ConfigDict, BaseModel',
        'import uvicorn, speech, httpx',
        'assert hasattr(BaseModel,"model_validate_json") and speech.ffmpeg() and find_spec("whisper") and find_spec("torch")',
      ].join('\n'),
    ],
    true,
  )
  const marker = '.venv-rehearsal/.installed'
  if (ready && (py[0] !== venv || newest(marker) >= newest('requirements.txt'))) return py
  console.log('전용 환경에 음성 인식과 서버 패키지를 준비합니다. 첫 설치는 시간이 걸릴 수 있어요.')
  if (py[0] !== venv) run(py, ['-m', 'venv', '.venv-rehearsal'])
  const pip = ['-m', 'pip', 'install', '--disable-pip-version-check']
  if (process.platform === 'linux' && process.arch === 'x64') {
    run([venv], [...pip, 'torch', '--index-url', 'https://download.pytorch.org/whl/cpu'])
  }
  run([venv], [...pip, '-r', 'requirements.txt'])
  writeFileSync(marker, 'ok\n')
  return [venv]
}

const py = python()
if (testing) {
  run(py, ['-m', 'unittest', 'discover', '-s', 'tests'])
} else {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (!((major === 20 && minor >= 19) || major > 22 || (major === 22 && minor >= 12))) {
    console.error('Node.js 22.12 이상 또는 20.19 이상의 20.x 버전이 필요해요.')
    process.exit(1)
  }
  const deps = 'node_modules/.package-lock.json'
  const reinstall = !existsSync('node_modules/vite') || newest(deps) < newest('package-lock.json')
  if (reinstall) run(npm, ['ci', '--include=dev', '--no-audit', '--no-fund'])
  const buildTime = newest('dist/index.html')
  if (
    reinstall ||
    !buildTime ||
    ['src', 'public', 'index.html', 'questions.json', 'package-lock.json', 'tsconfig.json'].some(
      (f) => newest(f) > buildTime,
    )
  ) {
    run(npm, ['run', 'build'])
  }
  run(py, [
    '-c',
    [
      'from speech import MODEL',
      'if not MODEL.is_file():',
      '    print("한국어 받아쓰기를 위해 Whisper base 모델을 처음 한 번 내려받습니다.",flush=True)',
      '    try:',
      '        import whisper',
      '        whisper.load_model("base", device="cpu", download_root=str(MODEL.parent))',
      '    except Exception as exc:',
      '        print("음성 모델 준비에 실패했어요. 텍스트 모드로 시작합니다.",type(exc).__name__)',
    ].join('\n'),
  ])
  console.log('리허설  http://127.0.0.1:' + (process.env.PORT || '8765'))
  run(py, ['server.py'])
}
