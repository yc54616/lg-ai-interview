import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Mic,
  Video,
  Volume2,
  Expand,
  Shrink,
  RotateCw,
  Play,
  X,
  Headphones,
  Check,
  AudioLines,
  SlidersHorizontal,
  Unplug,
  VideoOff,
} from 'lucide-react'
import { capture, speakTest } from './media'

const Waves = memo(function Waves() {
  // Ribbons drawn in SVG stay sharp at every preview size.
  return (
    <svg
      className="waves"
      width="100%"
      height="100%"
      viewBox="0 0 720 440"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="haze">
          <stop stopColor="#3650ad" stopOpacity=".45" />
          <stop offset="1" stopColor="#273783" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="ribbon">
          <stop stopColor="#5be1ff" />
          <stop offset=".18" stopColor="#5465ff" />
          <stop offset=".4" stopColor="#5562ed" stopOpacity=".25" />
          <stop offset=".56" stopColor="#9181ff" stopOpacity=".1" />
          <stop offset=".8" stopColor="#8f68fc" />
          <stop offset="1" stopColor="#c6b4ff" />
        </linearGradient>
        <pattern id="dot" width="23" height="23" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".75" fill="#adbdff" opacity=".22" />
        </pattern>
      </defs>
      <ellipse cx="360" cy="216" rx="380" ry="275" fill="url(#haze)" />
      <rect width="720" height="440" fill="url(#dot)" />
      {Array.from({ length: 46 }, (_, i) => {
        const u = i / 45
        return (
          <path
            key={i}
            stroke="url(#ribbon)"
            strokeOpacity={0.24 + u * 0.42}
            strokeWidth=".86"
            fill="none"
            d={`M-5,${215 + 132 * u} C 100,${76 + 260 * u} 166,${416 - 172 * u} 333,${315 + 25 * u} S 586,${95 + 255 * u} 726,${217 + 41 * u}`}
          />
        )
      })}
      {Array.from({ length: 22 }, (_, i) => {
        const u = i / 21
        return (
          <path
            key={i}
            stroke="url(#ribbon)"
            strokeOpacity=".28"
            strokeWidth=".85"
            fill="none"
            d={`M-8,${341 - 40 * u} C 102,${340 - 99 * u} 175,${148 + 120 * u} 362,295 S 584,${398 - 155 * u} 729,${278 - 150 * u}`}
          />
        )
      })}
    </svg>
  )
})

function LiveVideo({ stream }: { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const el = video.current!
    el.srcObject = stream
    return () => {
      el.srcObject = null
    }
  }, [stream])
  return (
    <video className="live-video" ref={video} autoPlay playsInline muted aria-label="카메라 미리보기" />
  )
}

export function Meter({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!stream) return
    const ctx = new AudioContext()
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(analyser)
    const data = new Float32Array(analyser.fftSize)
    let frame = 0,
      peak = 0
    function render() {
      analyser.getFloatTimeDomainData(data)
      let value = 0
      for (const v of data) value += v * v
      peak = Math.max(peak * 0.92, Math.min(1, Math.sqrt(value / data.length) * 9))
      ref.current?.style.setProperty('--level', String(Math.round(peak * 14) / 14))
      frame = requestAnimationFrame(render)
    }
    render()
    return () => {
      cancelAnimationFrame(frame)
      void ctx.close()
    }
  }, [stream])
  return (
    <div className="meter" role="img" aria-label="마이크 입력 크기" ref={ref}>
      <div />
    </div>
  )
}

export function Preview({
  stream,
  badge,
  children,
  overlay,
  active = false,
}: {
  stream: MediaStream | null
  badge: ReactNode
  children?: ReactNode
  overlay?: ReactNode
  active?: boolean
}) {
  const [zoom, setZoom] = useState(false)
  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoom(false)
    }
    if (zoom) window.addEventListener('keydown', dismiss)
    return () => window.removeEventListener('keydown', dismiss)
  }, [zoom])
  const onCamera = stream && stream.getVideoTracks().length > 0
  return (
    <div className={'preview' + (zoom ? ' expanded' : '') + (onCamera ? ' on-camera' : '')}>
      {onCamera ? <LiveVideo stream={stream} /> : <Waves />}
      <div className="preview-top">
        <span className="preview-badge">{badge}</span>
        {!active && (
          <button
            className="ghost-icon"
            title={zoom ? '미리보기 축소' : '미리보기 확대'}
            aria-label={zoom ? '미리보기 축소' : '미리보기 확대'}
            onClick={() => setZoom(!zoom)}
          >
            {zoom ? <Shrink size={18} /> : <Expand size={18} />}
          </button>
        )}
      </div>
      {!onCamera && (
        <div className="preview-content">
          {children || (
            <>
              <div className="device-symbol">
                <AudioLines size={34} />
              </div>
              <h2>음성으로 연습 중</h2>
            </>
          )}
        </div>
      )}
      {overlay}
    </div>
  )
}

export function DeviceBar({
  stream,
  connect,
  disconnect,
  checking,
  setChecking,
  changeDevices,
}: {
  changeDevices: (v: string, a: string) => void
  stream: MediaStream | null
  connect: () => void
  disconnect: () => void
  checking: boolean
  setChecking: (v: boolean) => void
}) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [open, setOpen] = useState(false)
  const [videoId, setVideoId] = useState(stream?.getVideoTracks()[0]?.getSettings().deviceId || '')
  const [audioId, setAudioId] = useState(stream?.getAudioTracks()[0]?.getSettings().deviceId || '')
  useEffect(() => {
    if (!stream || !navigator.mediaDevices.enumerateDevices) return
    const refresh = () =>
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setDevices(list.filter((d) => !!d.deviceId)))
        .catch(() => {})
    void refresh()
    navigator.mediaDevices.addEventListener('devicechange', refresh)
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh)
  }, [stream])
  const [playing, setPlaying] = useState(false)
  const [sample, setSample] = useState('')
  const [error, setError] = useState('')
  const [waiting, setWaiting] = useState(false)
  const stopper = useRef<ReturnType<typeof capture> | null>(null)
  const timer = useRef<number>(0)
  const alive = useRef(true)
  useEffect(
    () => () => {
      alive.current = false
      clearTimeout(timer.current)
      if (stopper.current)
        void stopper
          .current(0)
          .then((t) => t.url && URL.revokeObjectURL(t.url))
          .catch(() => {})
    },
    [],
  )
  useEffect(
    () => () => {
      if (sample) URL.revokeObjectURL(sample)
    },
    [sample],
  )
  const finish = async () => {
    const stop = stopper.current
    if (!stop) return
    stopper.current = null
    clearTimeout(timer.current)
    setWaiting(true)
    try {
      const t = await stop(5)
      if (!alive.current) {
        if (t.url) URL.revokeObjectURL(t.url)
        return
      }
      setSample(t.url || '')
    } catch {
      setError('시험 녹화에 실패했어요. 장치를 다시 연결해 주세요.')
    } finally {
      setWaiting(false)
      setChecking(false)
    }
  }
  function check() {
    if (!stream || waiting) return
    if (checking) {
      void finish()
      return
    }
    setSample('')
    setError('')
    try {
      stopper.current = capture(stream, stream.getVideoTracks().length ? 'video' : 'audio')
      setChecking(true)
      timer.current = window.setTimeout(() => void finish(), 5000)
    } catch {
      setError('시험 녹화를 시작할 수 없어요. Chrome에서 다시 시도해 주세요.')
    }
  }
  const camera = !!stream?.getVideoTracks().length
  return (
    <>
      <div className="device-bar">
        <button
          className={camera ? 'device-ok' : ''}
          disabled={checking || waiting}
          onClick={stream ? disconnect : connect}
          title={stream ? '연결 해제' : '장치 연결하기'}
        >
          {stream ? camera ? <Video /> : <VideoOff /> : <Video />}
          {stream ? (
            <>
              <span>{camera ? '카메라 켜짐' : '음성 모드'}</span>
              <Unplug className="tiny" />
            </>
          ) : (
            <span>카메라</span>
          )}
        </button>
        <span className="bar-sep" />
        <div className={'device-mic ' + (stream ? 'device-ok' : '')}>
          <Mic />
          <span>마이크</span>
          <Meter stream={stream} />
        </div>
        <span className="bar-sep" />
        <button
          className="speaker"
          disabled={playing || checking}
          onClick={() => {
            try {
              speakTest()
              setPlaying(true)
              window.setTimeout(() => setPlaying(false), 980)
            } catch {
              setError('소리를 재생할 수 없어요. 브라우저의 소리 설정을 확인해 주세요.')
            }
          }}
        >
          <Volume2 />
          {playing ? '재생 중' : '스피커 테스트'}
        </button>
      </div>
      {stream && (
        <div className="sample-bar">
          <span>
            <Headphones size={16} />
            {checking
              ? '시험 녹화 중…'
              : sample
                ? '녹화 결과를 확인하세요'
                : '얼굴과 목소리를 미리 확인해 보세요'}
          </span>
          {!!devices.length && (
            <button
              className="link"
              disabled={checking}
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <SlidersHorizontal />
              장치 변경
            </button>
          )}
          <button className="link" onClick={check} disabled={waiting}>
            {sample ? <RotateCw size={15} /> : <Play size={15} />}
            {checking ? '녹화 마치기' : sample ? '다시 점검' : '5초 시험 녹화'}
          </button>
          {sample && (
            <button className="link" onClick={() => setSample('')}>
              <X size={16} />
              닫기
            </button>
          )}
        </div>
      )}
      {stream && open && (
        <div className="device-select">
          {camera && (
            <label>
              카메라
              <select value={videoId} onChange={(e) => setVideoId(e.target.value)}>
                <option value="">기본 카메라</option>
                {devices
                  .filter((d) => d.kind === 'videoinput')
                  .map((d, i) => (
                    <option key={d.deviceId} value={d.deviceId}>
                      {d.label || '카메라 ' + (i + 1)}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <label>
            마이크
            <select value={audioId} onChange={(e) => setAudioId(e.target.value)}>
              <option value="">기본 마이크</option>
              {devices
                .filter((d) => d.kind === 'audioinput')
                .map((d, i) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label || '마이크 ' + (i + 1)}
                  </option>
                ))}
            </select>
          </label>
          <button className="link" disabled={checking} onClick={() => changeDevices(videoId, audioId)}>
            적용하기
          </button>
        </div>
      )}
      {sample && (
        <div className="check-sample">
          {camera ? <video controls playsInline src={sample} /> : <audio controls src={sample} />}
        </div>
      )}
      {error && <p className="inline-error">{error}</p>}
    </>
  )
}

export function Stepper({ step }: { step: number }) {
  return (
    <ol className="stepper" aria-label="면접 진행 단계">
      {['환경 점검', '면접 진행', '결과 확인'].map((title, i) => (
        <li
          key={title}
          aria-current={step === i ? 'step' : undefined}
          className={step === i ? 'current' : step > i ? 'complete' : ''}
        >
          <span>{step > i ? <Check size={15} /> : i + 1}</span>
          {title}
        </li>
      ))}
    </ol>
  )
}
