import sets from '../questions.json'

export { sets }
export type Question = (typeof sets)[number]['questions'][number]
// Saved reports use the original array indices. Keep random modes outside that range.
export const MIXED = -1
export const ALL_RANDOM = -2
export const isRandomSet = (index: number) => index === MIXED || index === ALL_RANDOM
export const QUESTION_COUNT = sets[0].questions.length
const allQuestions = sets.flatMap<Question>((s) => s.questions)
export const BANK_SIZE = allQuestions.length
const variants = sets.map((set, index) => ({ ...set, index })).slice(1)
export const chapters = variants.filter((s) => 'section' in s.questions[0])
export const generalSets = variants.filter((s) => !('section' in s.questions[0]))

export function setTitle(index: number) {
  if (index === ALL_RANDOM) return '전체 랜덤 · 기출과 변형'
  return index === MIXED ? `전공 종합 · 무작위 ${QUESTION_COUNT}문항` : sets[index].title
}

function draw<T>(items: readonly T[]): T[] {
  const pool = [...items]
  return Array.from(
    { length: QUESTION_COUNT },
    () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0],
  )
}

export function questionsFor(index: number): Question[] {
  if (index === ALL_RANDOM) return draw(allQuestions)
  if (index === MIXED) {
    return draw(chapters).map(({ questions }) => questions[Math.floor(Math.random() * questions.length)])
  }
  return sets[index].questions
}

export type Mode = 'video' | 'audio' | 'text'
export type Options = { set: number; duration: number; auto: boolean }
export const dimensions = [
  ['accuracy', '전공 정확성', 40],
  ['relevance', '질문 부합도', 20],
  ['structure', '논리 구성', 20],
  ['application', '실무 적용', 10],
  ['clarity', '표현 명료성', 10],
] as const
export type Feedback = Record<(typeof dimensions)[number][0], number> & {
  strength: string
  fix: string
  rewrite: string
  tip: string
}
export type Take = {
  mode: Mode
  url?: string
  audio?: Blob
  text: string
  seconds: number
  feedback?: Feedback
}
export type Item = { question: Question; takes: Take[]; selected: number }
export type Report = { id: string; at: number; set: number; results: Item[] }
export function total(f: Feedback) {
  return dimensions.reduce((sum, [key]) => sum + f[key], 0)
}
export function avg(items: Item[]) {
  const scored = items.map((i) => i.takes[i.selected]?.feedback).filter((f): f is Feedback => !!f)
  return scored.length ? Math.round(scored.reduce((s, f) => s + total(f), 0) / scored.length) : null
}
export const two = (n: number) => String(n).padStart(2, '0')
export const time = (n: number) => two(Math.floor(n / 60)) + ':' + two(n % 60)
export const MAX_TAKES = 2
export const PREP = 30

async function post<T>(path: string, data: Blob | string, signal: AbortSignal): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/' + path, {
      method: 'POST',
      signal,
      body: data,
      headers: {
        'X-Rehearsal': '1',
        'Content-Type': typeof data === 'string' ? 'application/json' : data.type,
      },
    })
  } catch {
    throw new Error('연습 서버와 연결이 끊겼어요. 연결을 확인하고 다시 요청해 주세요.')
  }
  const body = await response.json().catch(() => null)
  if (!body || !response.ok)
    throw new Error(
      typeof body?.detail === 'string'
        ? body.detail
        : '요청을 처리하지 못했어요. 잠시 후 다시 시도해 주세요.',
    )
  return body
}
export const transcribe = (blob: Blob, signal: AbortSignal) =>
  post<{ text: string }>('transcribe', blob, signal)
export const evaluate = (q: Question, answer: string, signal: AbortSignal) =>
  post<Feedback>('evaluate', JSON.stringify({ question_id: q.id, answer }), signal)

const STORE = 'rehearsal-history-v1'
export function historyList(): Report[] {
  try {
    return JSON.parse(localStorage.getItem(STORE) || '[]')
  } catch {
    return []
  }
}
export function storeHistory(reports: Report[]) {
  const json = JSON.stringify(reports.slice(0, 30), (key, v) =>
    key === 'audio' || key === 'url' ? undefined : v,
  )
  localStorage.setItem(STORE, json)
  return JSON.parse(json) as Report[]
}
