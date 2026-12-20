import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  History,
  LockKeyhole,
  Trash2,
  X,
} from 'lucide-react'
import {
  avg,
  historyList,
  isRandomSet,
  MAX_TAKES,
  questionsFor,
  sets,
  setTitle,
  storeHistory,
  type Item,
  type Mode,
  type Options,
  type Report,
  type Take,
} from './model'
import { Setup } from './Setup'
import { Stepper } from './Studio'
import { Live, QuestionBar } from './Live'
import { Review, Summary } from './Review'
import { stopDevices } from './media'
import './style.css'

function Help({ close }: { close: () => void }) {
  const modal = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    modal.current?.showModal()
  }, [])
  return (
    <dialog
      className="help"
      ref={modal}
      onCancel={close}
      onClick={(e) => {
        if (e.target === modal.current) close()
      }}
    >
      <div>
        <div className="between">
          <h2>연습 이용 안내</h2>
          <button className="icon" aria-label="닫기" onClick={close}>
            <X />
          </button>
        </div>
        <h3>1. 장치를 확인하세요</h3>
        <p>
          Chrome에서 카메라와 마이크 권한을 허용하고 5초 녹화로 점검하세요. 음성만 쓰거나 텍스트로
          진행해도 돼요.
        </p>
        <h3>2. 한 질문에 두 번까지 답해요</h3>
        <p>
          준비 중에 합성 음성으로 질문을 들을 수 있어요. 30초가 지나거나 바로 답변하기를 누르면 녹화가
          시작돼요. 답변 시간은 연습용 기본 90초로, 설정에서 바꿀 수 있어요. 첫 피드백을 확인한 뒤 한 번
          더 시도할 수 있어요.
        </p>
        <h3>3. 피드백을 확인하세요</h3>
        <p>
          이 PC에서 Whisper로 받아써요. AI 자동 피드백을 켜면 질문·평가 기준과 답변 텍스트가 로그인된
          Codex로 전송되고 계정 사용량에 반영돼요. 자동 평가를 끄고 받아쓰기를 수정한 뒤에 보낼 수도
          있어요.
        </p>
        <p>
          전공 정확성 40점, 질문 부합도와 논리 구성 각 20점, 실무 적용과 표현 명료성 각 10점이에요.
          평가에는 영상과 목소리를 사용하지 않아요.
        </p>
        <h3>
          <LockKeyhole size={17} /> 개인 연습용
        </h3>
        <p>
          실제 채용 시스템과 연결되지 않아요. 작년 문제는 복기 내용을 다듬었고, 변형 문제와 점수는
          연습용이에요. 개인정보나 실제 응시 코드는 입력하지 마세요. 녹화와 미저장 결과는 면접을 나가면
          사라져요.
        </p>
        <button className="primary full" onClick={close}>
          확인
        </button>
      </div>
    </dialog>
  )
}

type Page = 'setup' | 'live' | 'review' | 'summary' | 'history'
function App() {
  const [page, setPage] = useState<Page>('setup')
  const [options, change] = useState<Options>({ set: 0, duration: 90, auto: true })
  const [help, setHelp] = useState(false)
  const [autoGrade, setAutoGrade] = useState(false)
  const [mode, setMode] = useState<Mode>('video')
  const [takes, setTakes] = useState<Take[]>([])
  const [results, setResults] = useState<Item[]>([])
  const [report, setReport] = useState<Report | null>(null)
  const [archive, setArchive] = useState<Report[]>(historyList)
  const stream = useRef<MediaStream | null>(null)
  const clips = useRef(new Set<string>())
  const [questions, setQuestions] = useState(() => questionsFor(0))
  const index = results.length
  const active = page === 'live' || page === 'review'
  const canRetry = mode === 'text' || !!stream.current?.getTracks().every((t) => t.readyState === 'live')
  function release() {
    stopDevices(stream.current)
    stream.current = null
    clips.current.forEach((url) => URL.revokeObjectURL(url))
    clips.current.clear()
  }
  function go(p: Page) {
    if (p === 'live')
      stream.current?.getTracks().forEach((t) => {
        t.enabled = true
      })
    setPage(p)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function leave(p: Page = 'setup') {
    if (
      (active || (page === 'summary' && !saved)) &&
      !window.confirm('지금 나가면 이번 면접의 녹화와 미저장 답변이 사라져요. 나갈까요?')
    )
      return
    release()
    setResults([])
    setTakes([])
    setReport(null)
    go(p)
  }
  function start(connected: MediaStream | null, m: Mode, auto: boolean) {
    setQuestions(questionsFor(options.set))
    setAutoGrade(auto)
    stream.current = connected
    setMode(m)
    setTakes([])
    setResults([])
    go('live')
  }
  function finish(take: Take) {
    stream.current?.getTracks().forEach((t) => {
      t.enabled = false
    })
    if (take.url) clips.current.add(take.url)
    setTakes([...takes, take])
    go('review')
  }
  function retry(list: Take[]) {
    if (list.length >= MAX_TAKES) return
    if (!canRetry) {
      stopDevices(stream.current)
      stream.current = null
      setMode('text')
    }
    setTakes(list)
    go('live')
  }
  function next(item: Item) {
    const finished = [...results, item]
    setResults(finished)
    setTakes([])
    if (finished.length === questions.length) {
      stopDevices(stream.current)
      stream.current = null
      setReport({ id: crypto.randomUUID(), at: Date.now(), set: options.set, results: finished })
      go('summary')
    } else {
      if (!canRetry) {
        stopDevices(stream.current)
        stream.current = null
        setMode('text')
      }
      go('live')
    }
  }
  function updateHistory(items: Report[]) {
    try {
      setArchive(storeHistory(items))
    } catch {
      window.alert('저장 공간이 부족하거나 브라우저에서 저장을 허용하지 않았어요.')
    }
  }
  const saved = !!report && archive.some((r) => r.id === report.id)
  useEffect(() => {
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    if (active || (page === 'summary' && !saved)) window.addEventListener('beforeunload', unload)
    return () => window.removeEventListener('beforeunload', unload)
  }, [active, page, saved])
  useEffect(() => () => release(), [])
  return (
    <>
      <header>
        <div className="wrap top">
          <button className="brand" onClick={() => leave()}>
            <img width={36} height={36} src="/mark.svg" alt="" />
            리허설
          </button>
          {!active ? (
            <nav>
              <button aria-current={page !== 'history' ? 'page' : undefined} onClick={() => leave()}>
                모의면접
              </button>
              <button
                aria-current={page === 'history' ? 'page' : undefined}
                onClick={() => leave('history')}
              >
                연습 기록
              </button>
            </nav>
          ) : (
            <span className="header-track">
              LG유플러스 <span>·</span> 정보보호 직무
            </span>
          )}
          {!active ? (
            <button aria-label="이용 안내" className="help-button" onClick={() => setHelp(true)}>
              <CircleHelp />
              <span>이용 안내</span>
            </button>
          ) : (
            <span className="fine-label">{setTitle(options.set)}</span>
          )}
        </div>
      </header>
      {page === 'setup' && <Setup options={options} change={change} start={start} />}
      {active && (
        <main className="wrap practice">
          <QuestionBar
            index={index}
            total={questions.length}
            title={page === 'live' ? '면접 진행' : '답변 확인'}
            quit={() => leave()}
          />
          {page === 'live' ? (
            <Live
              stream={stream.current}
              mode={mode}
              question={questions[index]}
              index={index}
              attempt={takes.length + 1}
              duration={options.duration}
              finish={finish}
              exit={() => leave()}
            />
          ) : (
            <Review
              initial={takes}
              auto={autoGrade}
              question={questions[index]}
              last={index === questions.length - 1}
              canRetry={canRetry}
              retry={retry}
              next={next}
            />
          )}
        </main>
      )}
      {page === 'summary' && report && (
        <main className="wrap">
          <div className="title-line">
            <div>
              <h1>면접 결과</h1>
              <p>다섯 문항을 모두 마쳤어요. 두 답변을 비교하며 복습해 보세요.</p>
            </div>
            <Stepper step={2} />
          </div>
          <Summary
            report={report}
            saved={saved}
            save={() => updateHistory([report, ...archive])}
            close={() => leave()}
            again={() => {
              if (!isRandomSet(options.set)) change({ ...options, set: (options.set + 1) % sets.length })
              leave()
            }}
          />
        </main>
      )}
      {page === 'history' && (
        <main className="wrap">
          <div className="title-line">
            <div>
              <h1>연습 기록</h1>
              <p>이 브라우저에 직접 저장한 최근 30개의 기록이에요.</p>
            </div>
          </div>
          {report ? (
            <Summary report={report} saved archived save={() => {}} close={() => leave('history')} />
          ) : archive.length ? (
            <div className="card archive">
              {archive.map((r) => (
                <div key={r.id}>
                  <button onClick={() => setReport(r)}>
                    <CalendarDays />
                    <span>
                      <b>{setTitle(r.set)}</b>
                      <small>{new Date(r.at).toLocaleString('ko-KR')}</small>
                    </span>
                    <strong>{avg(r.results) === null ? '미평가' : avg(r.results) + '점'}</strong>
                    <ChevronRight />
                  </button>
                  <button
                    className="icon"
                    title="이 기록 삭제"
                    aria-label="이 기록 삭제"
                    onClick={() => {
                      if (window.confirm('저장한 연습 기록을 삭제할까요?'))
                        updateHistory(archive.filter((other) => other.id !== r.id))
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <section className="card empty">
              <History size={42} />
              <h2>아직 저장한 기록이 없어요</h2>
              <p>다섯 문항을 마치고 결과 화면에서 연습 기록을 저장하세요.</p>
              <button className="primary" onClick={() => leave()}>
                면접 준비하기 <ArrowRight />
              </button>
            </section>
          )}
        </main>
      )}
      {help && <Help close={() => setHelp(false)} />}
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
