import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  CircleStop,
  Keyboard,
  LoaderCircle,
  Mic,
  Play,
  Send,
  Volume2,
  X,
} from 'lucide-react'
import { capture } from './media'
import { MAX_TAKES, PREP, time, two, type Mode, type Question, type Take } from './model'
import { Meter, Preview } from './Studio'

export function QuestionBar({
  index,
  total,
  quit,
  title,
}: {
  index: number
  total: number
  quit: () => void
  title: string
}) {
  return (
    <div className="question-bar">
      <div className="question-tracker">
        <strong>{title}</strong>
        <div aria-label={`${total}문제 중 ${index + 1}번째`}>
          {Array.from({ length: total }, (_, i) => (
            <i key={i} className={i <= index ? 'done' : ''} />
          ))}
        </div>
        <span>
          <b>{two(index + 1)}</b> / {two(total)}
        </span>
      </div>
      <button className="exit" onClick={quit}>
        <X size={17} />
        연습 종료
      </button>
    </div>
  )
}

export function Live({
  stream,
  mode,
  question,
  index,
  attempt,
  duration,
  finish,
  exit,
}: {
  stream: MediaStream | null
  mode: Mode
  question: Question
  index: number
  attempt: number
  duration: number
  finish: (t: Take) => void
  exit: () => void
}) {
  const [phase, setPhase] = useState<'prepare' | 'answer' | 'busy' | 'error'>('prepare')
  const [left, setLeft] = useState(PREP)
  const [text, setText] = useState('')
  const [reading, setReading] = useState(false)
  const voice = useRef<HTMLAudioElement | null>(null)
  const [error, setError] = useState('')
  const started = useRef(performance.now())
  const stopping = useRef(false)
  const stop = useRef<ReturnType<typeof capture> | null>(null)
  const alive = useRef(true)
  const progress = useRef<'prepare' | 'answer' | 'busy' | 'error'>('prepare')
  const value = useRef('')
  const isText = mode === 'text'
  const prep = phase === 'prepare'
  const running = phase === 'answer'

  useEffect(() => {
    const player = new Audio('/questions/' + question.id + '.mp3')
    voice.current = player
    player.onended = () => setReading(false)
    return () => {
      alive.current = false
      player.pause()
      player.onended = null
      voice.current = null
      if (stop.current)
        void stop
          .current(0)
          .then((t) => t.url && URL.revokeObjectURL(t.url))
          .catch(() => {})
    }
  }, [])
  function read() {
    const player = voice.current
    if (!player) return
    if (reading) {
      player.pause()
      setReading(false)
      return
    }
    player.currentTime = 0
    setReading(true)
    void player.play().catch(() => setReading(false))
  }
  function begin() {
    if (progress.current !== 'prepare') return
    voice.current?.pause()
    try {
      if (mode !== 'text') stop.current = capture(stream!, mode)
      progress.current = 'answer'
      started.current = performance.now()
      setLeft(duration)
      setPhase('answer')
    } catch {
      fail('녹화를 시작할 수 없어요. 장치를 다시 점검하거나 텍스트로 계속할 수 있어요.')
    }
  }
  function fail(msg: string) {
    setError(msg)
    setPhase('error')
    progress.current = 'error'
  }
  async function end() {
    if (stopping.current || progress.current !== 'answer') return
    stopping.current = true
    progress.current = 'busy'
    setPhase('busy')
    const seconds = Math.min(
      duration,
      Math.max(1, Math.round((performance.now() - started.current) / 1000)),
    )
    const finishRecording = stop.current
    stop.current = null
    try {
      const take = finishRecording
        ? await finishRecording(seconds)
        : { mode: 'text' as const, seconds, text: value.current.trim(), url: undefined }
      if (alive.current) finish(take)
      else if (take.url) URL.revokeObjectURL(take.url)
    } catch {
      fail('녹화 도중 문제가 발생했어요. 이번 시도는 횟수에서 제외했어요.')
    }
  }
  useEffect(() => {
    function tick() {
      if (progress.current !== 'prepare' && progress.current !== 'answer') return
      const remaining = Math.max(
        0,
        Math.ceil(
          (progress.current === 'prepare' ? PREP : duration) -
            (performance.now() - started.current) / 1000,
        ),
      )
      setLeft(remaining)
      if (remaining === 0) {
        if (progress.current === 'prepare') begin()
        else void end()
      }
    }
    const timer = window.setInterval(tick, 150)
    function lost() {
      if (progress.current === 'answer') void end()
      else if (progress.current === 'prepare')
        fail('장치 연결이 끊겼어요. 다시 점검하거나 텍스트로 계속할 수 있어요.')
    }
    const tracks = stream?.getTracks() || []
    tracks.forEach((t) => t.addEventListener('ended', lost))
    return () => {
      clearInterval(timer)
      tracks.forEach((t) => t.removeEventListener('ended', lost))
    }
  }, [])
  const flag = (
    <>
      <i className={'dot ' + (prep ? 'blue' : running ? 'red' : '')} />
      {prep ? '생각 시간' : running ? (isText ? '작성 중' : '녹화 중') : '녹화 종료'}
    </>
  )
  const pill = (
    <span className="take-pill">
      {attempt}회차 <em>/ {MAX_TAKES}회</em>
    </span>
  )
  return (
    <div className="live-grid">
      {isText ? (
        <div className="card type-pad">
          <div>
            <span>
              <Keyboard size={19} />
              텍스트 연습
            </span>
            {pill}
          </div>
          {prep ? (
            <div className="type-ready">
              <Keyboard size={40} />
              <h3>잠시 후 입력창이 열려요</h3>
              <p>준비가 됐다면 바로 답변을 시작하세요.</p>
            </div>
          ) : (
            <textarea
              maxLength={4500}
              autoFocus
              placeholder="실제 면접에서 말하듯 답변을 작성해 보세요."
              value={text}
              onChange={(e) => {
                value.current = e.target.value
                setText(value.current)
              }}
              readOnly={!running}
              aria-label="내 답변"
            />
          )}
          <small>{text.length.toLocaleString()} / 4,500자</small>
        </div>
      ) : (
        <section className="card studio">
          <Preview
            stream={stream}
            active
            badge={flag}
            overlay={<div className="take-tag">{pill}</div>}
          />
          <div className="record-bar">
            <Mic size={18} />
            <Meter stream={stream} />
            <span>
              {prep ? '아직 녹화되지 않아요' : running ? '답변을 녹화하고 있어요' : '녹화가 멈췄어요'}
            </span>
          </div>
        </section>
      )}
      <section className="card task">
        <div className="question-number">
          <b>질문 {two(index + 1)}</b>
          {prep && (
            <button className="link" onClick={read}>
              <Volume2 size={16} />
              {reading ? '멈추기' : 'AI 음성 듣기'}
            </button>
          )}
        </div>
        <h2>{question.text}</h2>
        {phase === 'error' ? (
          <>
            <div className="notice">
              <AlertCircle />
              {error}
            </div>
            <button className="primary" onClick={() => finish({ text: '', seconds: 0, mode: 'text' })}>
              직접 입력하기
              <ArrowRight />
            </button>
            <button className="muted-button" onClick={exit}>
              연습 종료
            </button>
          </>
        ) : (
          <>
            <div className={'countdown ' + (running ? 'recording ' : '') + (left <= 10 ? 'urgent' : '')}>
              <div>
                <strong>{prep ? '생각할 시간' : running ? '남은 답변 시간' : '답변 정리 중'}</strong>
                <time role="timer">{time(left)}</time>
              </div>
              <div className="clock-track">
                <i style={{ width: (100 * left) / (prep ? PREP : duration) + '%' }} />
              </div>
              <p>
                {prep
                  ? `시간이 끝나면 ${duration}초 동안 ${isText ? '답변을 작성할 수 있어요.' : '자동으로 녹화해요.'}`
                  : '답변을 마치면 바로 확인할 수 있어요.'}
              </p>
            </div>
            <button
              className={'full primary ' + (running && !isText ? 'stop' : '')}
              disabled={phase === 'busy' || (isText && running && !text.trim())}
              onClick={() => (prep ? begin() : void end())}
            >
              {prep ? (
                <>
                  <Play />
                  바로 답변하기
                </>
              ) : phase === 'busy' ? (
                <>
                  <LoaderCircle className="spin" />
                  저장 중
                </>
              ) : isText ? (
                <>
                  <Send />
                  답변 제출
                </>
              ) : (
                <>
                  <CircleStop />
                  답변 마치기
                </>
              )}
            </button>
          </>
        )}
      </section>
    </div>
  )
}
