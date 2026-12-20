import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  CircleAlert,
  Clock3,
  FileText,
  Keyboard,
  Layers,
  LoaderCircle,
  Mic,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Sparkles,
  Timer,
  Video,
  VideoOff,
} from 'lucide-react'
import { DeviceBar, Preview, Stepper } from './Studio'
import { deviceError, stopDevices } from './media'
import {
  ALL_RANDOM,
  BANK_SIZE,
  chapters,
  generalSets,
  MAX_TAKES,
  MIXED,
  PREP,
  QUESTION_COUNT,
  setTitle,
  type Mode,
  type Options,
} from './model'

type Props = {
  options: Options
  change: (v: Options) => void
  start: (stream: MediaStream | null, mode: Mode, auto: boolean) => void
}
export function Setup({ options, change, start }: Props) {
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [pending, setPending] = useState(false)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<{ speech: boolean; codex: boolean; codexHint: string } | null>(
    null,
  )
  const [probing, setProbing] = useState(false)
  const alive = useRef(true)
  const currentStream = useRef<MediaStream | null>(null)
  const handedOff = useRef(false)
  const requestId = useRef(0)
  const parts = (v: Partial<Options>) => change({ ...options, ...v })
  function disconnect() {
    requestId.current++
    setChecking(false)
    setPending(false)
    stopDevices(currentStream.current)
    currentStream.current = null
    setStream(null)
  }
  async function probe() {
    setProbing(true)
    try {
      const response = await fetch('/api/status', {
        cache: 'no-store',
        signal: AbortSignal.timeout(12500),
      })
      if (!response.ok) throw new Error()
      setStatus(await response.json())
    } catch {
      setStatus({
        speech: false,
        codex: false,
        codexHint: '연습 서버와 연결이 끊겼어요. 서버를 다시 실행해 주세요.',
      })
    } finally {
      setProbing(false)
    }
  }
  useEffect(() => {
    void probe()
    return () => {
      alive.current = false
      if (!handedOff.current) stopDevices(currentStream.current)
    }
  }, [])
  async function connect(camera = true, launchAfter = false, videoId = '', audioId = '') {
    if (pending) return
    const id = ++requestId.current
    setPending(true)
    setError('')
    try {
      if (!('MediaRecorder' in window) || !navigator.mediaDevices?.getUserMedia)
        throw new Error('unsupported')
      const incoming = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(audioId ? { deviceId: { exact: audioId } } : {}),
        },
        video: camera
          ? {
              width: { ideal: 1280 },
              height: { ideal: 720 },
              frameRate: { ideal: 24 },
              facingMode: 'user',
              ...(videoId ? { deviceId: { exact: videoId } } : {}),
            }
          : false,
      })
      if (!alive.current || requestId.current !== id) {
        stopDevices(incoming)
        return
      }
      currentStream.current = incoming
      incoming.getTracks().forEach((t) =>
        t.addEventListener('ended', () => {
          if (alive.current && currentStream.current === incoming) {
            disconnect()
            setError('장치 연결이 끊겼어요. 다시 연결해 주세요.')
          }
        }),
      )
      if (launchAfter) {
        handedOff.current = true
        start(incoming, camera ? 'video' : 'audio', automatic)
      } else setStream(incoming)
    } catch (e) {
      if (requestId.current === id) setError(deviceError(e))
    } finally {
      if (requestId.current === id) setPending(false)
    }
  }
  function changeDevices(videoId: string, audioId: string) {
    const video = !!stream?.getVideoTracks().length
    disconnect()
    void connect(video, false, videoId, audioId)
  }
  function launch(textOnly = false) {
    if (textOnly) {
      disconnect()
      start(null, 'text', automatic)
      return
    }
    if (!stream) {
      void connect(true, true)
      return
    }
    handedOff.current = true
    start(stream, stream.getVideoTracks().length ? 'video' : 'audio', automatic)
  }
  const allRandom = options.set === ALL_RANDOM
  const variant = options.set !== 0 && !allRandom
  const automatic = !!status?.codex && options.auto
  const message =
    error ||
    status?.codexHint ||
    (status && !status.speech
      ? '음성 인식을 사용할 수 없어요. npm start로 다시 실행하거나 텍스트로 연습해 주세요.'
      : '')
  const blocked = pending || checking || !status
  return (
    <main className="wrap">
      <div className="title-line">
        <div>
          <h1>면접 준비</h1>
          <p>
            LG유플러스 산학장학생 <span className="dot-sep">·</span> 정보보호 직무
          </p>
        </div>
        <Stepper step={0} />
      </div>
      <div className="setup-grid">
        <div className="studio-col">
          <section className="card studio">
            <Preview
              stream={stream}
              badge={
                <>
                  <i className={'dot ' + (stream ? 'green' : '')} />
                  {stream ? '연결됨' : '미리보기'}
                </>
              }
            >
              {stream ? (
                <>
                  <div className="device-symbol">
                    <Mic size={32} />
                  </div>
                  <h2>마이크 연결 완료</h2>
                  <p>아래에서 음성 입력을 확인해 주세요.</p>
                </>
              ) : (
                <>
                  <div className="device-symbol">
                    <VideoOff size={31} strokeWidth={1.65} />
                  </div>
                  <h2>
                    {pending
                      ? '브라우저에서 장치 권한을 허용해 주세요'
                      : '카메라와 마이크를 연결해 주세요'}
                  </h2>
                  <button className="connect" onClick={() => (pending ? disconnect() : void connect())}>
                    {pending ? <LoaderCircle className="spin" /> : <Video />}
                    {pending ? '연결 취소' : '장치 연결하기'}
                  </button>
                  <button className="audio-only" disabled={pending} onClick={() => void connect(false)}>
                    마이크만 사용하기
                  </button>
                </>
              )}
            </Preview>
            <DeviceBar
              changeDevices={changeDevices}
              stream={stream}
              key={stream?.id || 'offline'}
              connect={() => void connect()}
              disconnect={disconnect}
              checking={checking}
              setChecking={setChecking}
            />
          </section>
          {message && (
            <div role="alert" className="notice">
              <CircleAlert />
              <span>{message}</span>
              {!error && (
                <button className="link recheck" disabled={probing} onClick={() => void probe()}>
                  {probing ? '확인 중' : '다시 확인'}
                </button>
              )}
            </div>
          )}
          <div className="privacy">
            <ShieldCheck size={18} />
            <p>녹화 영상은 이 탭에만 남고, 음성은 이 PC에서 텍스트로 변환돼요.</p>
          </div>
        </div>
        <section className="card controls">
          <div className="config-title">
            <h2>연습 설정</h2>
            <span aria-live="polite">
              {allRandom ? `기출·변형 ${BANK_SIZE}개 중 ` : '총 '}
              {QUESTION_COUNT}문항
            </span>
          </div>
          <div className="choices" role="group" aria-label="문제 유형">
            <button aria-pressed={options.set === 0} onClick={() => parts({ set: 0 })}>
              <FileText />
              작년 기출
            </button>
            <button aria-pressed={variant} onClick={() => parts({ set: variant ? options.set : MIXED })}>
              <Layers />
              변형 문제
            </button>
            <button aria-pressed={allRandom} onClick={() => parts({ set: ALL_RANDOM })}>
              <Shuffle />
              전체 랜덤
            </button>
          </div>
          {variant && (
            <label className="select set-select">
              <select
                aria-label="변형 문제 세트"
                value={options.set}
                onChange={(e) => parts({ set: Number(e.target.value) })}
              >
                <option value={MIXED}>{setTitle(MIXED)}</option>
                <optgroup label="전공 개념서 · 단원별 연습">
                  {chapters.map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.title}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="기출 응용과 실무">
                  {generalSets.map((s) => (
                    <option key={s.index} value={s.index}>
                      {s.title}
                    </option>
                  ))}
                </optgroup>
              </select>
              <ChevronDown />
            </label>
          )}
          <div className="options">
            <div>
              <span>
                <Clock3 />
                생각 시간
              </span>
              <strong>{PREP}초</strong>
            </div>
            <div>
              <span>
                <Timer />
                답변 시간
              </span>
              <label className="select">
                <select
                  aria-label="답변 시간"
                  value={options.duration}
                  onChange={(e) => parts({ duration: Number(e.target.value) })}
                >
                  {[30, 60, 90, 120, 150, 180, 240, 300].map((n) => (
                    <option key={n} value={n}>
                      {n}초
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            </div>
            <div>
              <span>
                <RotateCcw />
                녹화 기회
              </span>
              <strong>문항당 {MAX_TAKES}회</strong>
            </div>
          </div>
          <div className="ai-config">
            <div>
              <h3>
                <Sparkles />
                AI 자동 피드백
                {status?.codex && <small className="cli-status">Codex 연결됨</small>}
              </h3>
              <p>
                {!status
                  ? 'Codex 설치와 로그인을 확인하는 중이에요.'
                  : !status.codex
                    ? 'Codex 연결 후 평가할 수 있어요.'
                    : automatic
                      ? '질문과 답변 텍스트를 Codex에 보내요.'
                      : '원할 때만 직접 평가를 요청할 수 있어요.'}
              </p>
            </div>
            <button
              className="switch"
              role="switch"
              aria-label="AI 자동 피드백"
              disabled={!status?.codex}
              aria-checked={automatic}
              onClick={() => parts({ auto: !options.auto })}
            >
              <span>{options.auto && <Check size={13} />}</span>
            </button>
          </div>
          <button className="primary full start" disabled={blocked} onClick={() => launch()}>
            {checking ? '시험 녹화 중' : pending ? '장치 연결 중' : '면접 시작하기'}
            <ArrowRight />
          </button>
          <button className="text-start" disabled={checking || !status} onClick={() => launch(true)}>
            <Keyboard />
            텍스트로 연습하기
          </button>
        </section>
      </div>
    </main>
  )
}
