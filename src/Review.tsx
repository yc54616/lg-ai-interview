import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  Check,
  ChevronDown,
  Clock3,
  Download,
  FilePenLine,
  Gauge,
  Lightbulb,
  LoaderCircle,
  PencilLine,
  RotateCcw,
  Sparkles,
  ThumbsUp,
} from 'lucide-react'
import {
  MAX_TAKES,
  avg,
  dimensions,
  evaluate,
  isRandomSet,
  setTitle,
  time,
  total,
  transcribe,
  two,
  type Feedback,
  type Item,
  type Question,
  type Report,
  type Take,
} from './model'

function Recording({ take }: { take: Take }) {
  if (!take.url) return null
  return take.mode === 'video' ? (
    <video key={take.url} src={take.url} controls playsInline className="replay" />
  ) : (
    <audio className="replay" key={take.url} src={take.url} controls />
  )
}

function StudyGuide({ question, expanded = false }: { question: Question; expanded?: boolean }) {
  return (
    <details className="guide" open={expanded}>
      <summary>
        <span>복습 포인트{'section' in question && ` · 개념서 ${question.section}절`}</span>
        <ChevronDown size={17} />
      </summary>
      <p>
        <b>{question.label}</b> · {question.guide}
      </p>
    </details>
  )
}

function Score({ feedback, baseline }: { feedback: Feedback; baseline?: Feedback }) {
  const sum = total(feedback)
  const delta = baseline ? sum - total(baseline) : null
  return (
    <div className="score-area">
      <div className="score-grid">
        <div className="points" title="연습용 점수">
          <span>종합 점수</span>
          <div>
            <b>{sum}</b> / 100
          </div>
          {delta !== null && (
            <small>
              1회차 대비 {delta > 0 ? '+' : ''}
              {delta}점
            </small>
          )}
        </div>
        <div className="grades">
          {dimensions.map(([key, title, max]) => (
            <div key={key}>
              <span>{title}</span>
              <div>
                <i style={{ width: (feedback[key] / max) * 100 + '%' }} />
              </div>
              <strong>
                {feedback[key]}
                <small> / {max}</small>
              </strong>
            </div>
          ))}
        </div>
      </div>
      <div className="advice">
        <h4>
          <ThumbsUp />
          잘한 점
        </h4>
        <p>{feedback.strength}</p>
      </div>
      <div className="advice">
        <h4>
          <PencilLine />
          보완할 점
        </h4>
        <p>{feedback.fix}</p>
      </div>
      <div className="rewrite">
        <h4>
          <Sparkles />
          이렇게 말해 보세요
        </h4>
        <p>{feedback.rewrite}</p>
      </div>
      <div className="tip">
        <Lightbulb />
        <p>{feedback.tip}</p>
      </div>
    </div>
  )
}
function TakeTabs({
  takes,
  index,
  choose,
  disabled = false,
}: {
  takes: Take[]
  index: number
  choose: (t: number) => void
  disabled?: boolean
}) {
  return (
    <div className="take-tabs">
      {takes.map((v, i) => (
        <button key={i} aria-pressed={i === index} onClick={() => choose(i)} disabled={disabled}>
          {i + 1}회차{v.feedback ? ' · ' + total(v.feedback) + '점' : ''}
        </button>
      ))}
    </div>
  )
}

export function Review({
  question,
  initial,
  auto,
  last,
  canRetry,
  retry,
  next,
}: {
  question: Question
  initial: Take[]
  auto: boolean
  last: boolean
  canRetry: boolean
  retry: (takes: Take[]) => void
  next: (item: Item) => void
}) {
  const [takes, setTakes] = useState(initial)
  const [active, setActive] = useState(initial.length - 1)
  const [phase, setPhase] = useState<'speech' | 'grading' | 'idle'>('idle')
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const request = useRef<AbortController | null>(null)
  const current = takes[active]
  const pending = phase !== 'idle'
  function patch(index: number, data: Partial<Take>) {
    setTakes((all) => all.map((a, i) => (i === index ? { ...a, ...data } : a)))
  }
  function cancel() {
    request.current?.abort()
    setPhase('idle')
  }
  async function analyze(index: number, action: 'auto' | 'listen' | 'grade') {
    const target = takes[index]
    let text = target.text
    const controller = new AbortController()
    const signal = controller.signal
    request.current = controller
    setError('')
    try {
      if (action !== 'grade' && target.audio) {
        setPhase('speech')
        const response = await transcribe(target.audio, signal)
        if (signal.aborted) return
        text = response.text
        patch(index, { text, feedback: undefined })
      }
      if (text && (action === 'grade' || (action === 'auto' && auto))) {
        setPhase('grading')
        const feedback = await evaluate(question, text, signal)
        if (!signal.aborted) patch(index, { feedback })
      }
      if (!text && !signal.aborted) {
        setDraft('')
        setEditing(true)
        setError('답변을 직접 입력하면 평가를 요청할 수 있어요.')
      }
    } catch (e) {
      if (!signal.aborted) setError((e as Error).message)
    } finally {
      if (!signal.aborted) setPhase('idle')
    }
  }
  useEffect(() => {
    void analyze(initial.length - 1, 'auto')
    return () => request.current?.abort()
  }, [])
  const choose = (n: number) => {
    setActive(n)
    setEditing(false)
    setError('')
  }
  const change = () => {
    const text = draft.trim()
    if (text !== current.text) patch(active, { text, feedback: undefined })
    setEditing(false)
    setError('')
  }
  return (
    <>
      <section className="review-title">
        <h2>{question.text}</h2>
        <TakeTabs takes={takes} index={active} choose={choose} disabled={pending || editing} />
      </section>
      <div className="review-grid">
        <div className="card answer-box">
          <Recording take={current} />
          <div className="answer-notes">
            <div className="between">
              <h3>내 답변</h3>
              <span className="small-time">
                <Clock3 size={15} />
                {time(current.seconds)}
              </span>
            </div>
            {editing ? (
              <>
                <textarea
                  className="edit"
                  aria-label="답변 수정"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={4500}
                  placeholder="내가 말한 답변을 적어 주세요."
                />
                {current.feedback && <small>수정하면 이 회차의 이전 평가는 초기화돼요.</small>}
                <div className="actions-end">
                  <button className="link muted" onClick={() => setEditing(false)}>
                    취소
                  </button>
                  <button className="link" onClick={change} disabled={!draft.trim()}>
                    <Check size={15} />
                    수정 완료
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  {phase === 'speech'
                    ? '이 PC에서 한국어 음성을 인식하고 있어요.'
                    : current.text || '인식된 답변이 없어요.'}
                </p>
                <div className="between">
                  <button
                    className="link"
                    disabled={pending}
                    onClick={() => {
                      setDraft(current.text)
                      setEditing(true)
                    }}
                  >
                    <FilePenLine size={16} />
                    {current.text ? '답변 수정' : '직접 입력'}
                  </button>
                  {current.audio && !current.text && !pending && (
                    <button className="link" onClick={() => void analyze(active, 'listen')}>
                      다시 받아쓰기
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
        <section className="card results">
          <div className="between">
            <h3>
              <Sparkles />
              AI 피드백
            </h3>
            <span className="fine-label">연습용 평가</span>
          </div>
          {pending ? (
            <div className="working" role="status">
              <LoaderCircle size={32} className="spin" />
              <h3>{phase === 'speech' ? '답변을 받아쓰고 있어요' : '답변을 평가하고 있어요'}</h3>
              <p>
                {phase === 'speech'
                  ? '녹화 영상은 브라우저에 남아요.'
                  : '질문과 답변 텍스트를 바탕으로 교정 예시를 만들어요.'}
              </p>
              <button className="link" onClick={cancel}>
                중단하기
              </button>
            </div>
          ) : current.feedback ? (
            <Score feedback={current.feedback} baseline={active === 1 ? takes[0].feedback : undefined} />
          ) : (
            <>
              {error && (
                <div className="notice" role="alert">
                  <AlertCircle />
                  {error}
                </div>
              )}
              <div className="working compact">
                <p>질문과 답변 텍스트를 Codex에 보내 평가받아요.</p>
                <button
                  className="primary"
                  disabled={!current.text || editing}
                  onClick={() => void analyze(active, 'grade')}
                >
                  <Sparkles />
                  AI 평가 요청
                </button>
              </div>
            </>
          )}
          {!pending && <StudyGuide question={question} />}
        </section>
      </div>
      <div className="review-actions">
        <span>
          {takes.length === MAX_TAKES
            ? `${active + 1}회차를 최종 답변으로 선택했어요.`
            : '한 번 더 답변하고 두 결과를 비교할 수 있어요.'}
        </span>
        {takes.length < MAX_TAKES && (
          <button className="secondary" disabled={pending || editing} onClick={() => retry(takes)}>
            <RotateCcw />
            {canRetry ? '다시 답변하기' : '텍스트로 재도전'}
          </button>
        )}
        <button
          className="primary"
          disabled={pending || editing}
          onClick={() => next({ question, takes, selected: active })}
        >
          {last ? '결과 확인' : '다음 질문'}
          <ArrowRight />
        </button>
      </div>
    </>
  )
}

function ReportItem({ item, num }: { item: Item; num: number }) {
  const { question, takes, selected } = item
  const [current, setCurrent] = useState(selected)
  const take = takes[current]
  const result = takes[selected].feedback
  return (
    <details className="report-item">
      <summary>
        <b>{two(num)}</b>
        <span>{question.text}</span>
        <strong>{result ? total(result) + '점' : '미평가'}</strong>
        <ChevronDown />
      </summary>
      <div className="report-details">
        <div>
          <TakeTabs takes={takes} index={current} choose={setCurrent} />
          <Recording take={take} />
          <h4>
            내 답변 · {time(take.seconds)}
            {selected === current ? ' · 최종 선택' : ''}
          </h4>
          <p>{take.text || '텍스트 없음'}</p>
        </div>
        <div>
          {take.feedback && (
            <Score feedback={take.feedback} baseline={current === 1 ? takes[0].feedback : undefined} />
          )}
          <StudyGuide question={question} expanded={!take.feedback} />
        </div>
      </div>
    </details>
  )
}

export function Summary({
  report,
  saved,
  save,
  close,
  again,
  archived = false,
}: {
  report: Report
  saved: boolean
  save: () => void
  close: () => void
  again?: () => void
  archived?: boolean
}) {
  const { results, set } = report
  const graded = results.filter((i) => i.takes[i.selected].feedback).length
  const seconds = results.reduce((a, i) => a + i.takes.reduce((s, t) => s + t.seconds, 0), 0)
  return (
    <>
      <div className="metrics card">
        <div>
          <Gauge />
          <p>평균 점수</p>
          <b>
            {avg(results) ?? '–'}
            <small> / 100</small>
          </b>
        </div>
        <div>
          <Check />
          <p>평가된 문항</p>
          <b>
            {graded}
            <small> / {results.length}</small>
          </b>
        </div>
        <div>
          <Clock3 />
          <p>전체 답변 시간</p>
          <b>{time(seconds)}</b>
        </div>
      </div>
      <div className="between report-top">
        <h2>{setTitle(set)}</h2>
        <span className="small-time">
          <Calendar size={16} />
          {new Date(report.at).toLocaleString('ko-KR')}
        </span>
      </div>
      <div className="card report-list">
        {results.map((item, i) => (
          <ReportItem key={item.question.id} num={i + 1} item={item} />
        ))}
      </div>
      {!archived && (
        <p className="report-note">
          각 질문을 열면 회차별 답변을 볼 수 있어요. 연습을 나가면 녹화는 사라지고, 저장한 텍스트와
          점수만 이 브라우저에 남아요.
        </p>
      )}
      <div className="actions-end footer-actions">
        {!archived && (
          <button className="secondary" onClick={save} disabled={saved}>
            {saved ? <Check /> : <Download />}
            {saved ? '기록 저장됨' : '연습 기록 저장'}
          </button>
        )}
        {again && (
          <button className="secondary" onClick={again}>
            {isRandomSet(set) ? '다시 섞어 연습' : '다음 세트 연습'}
          </button>
        )}
        <button className="primary" onClick={close}>
          {archived ? '기록 목록' : '처음으로'}
          <ArrowRight />
        </button>
      </div>
    </>
  )
}
