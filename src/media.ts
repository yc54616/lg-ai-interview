import type { Mode, Take } from './model'

export function stopDevices(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop())
}

export function deviceError(error: unknown) {
  switch ((error as DOMException)?.name) {
    case 'NotAllowedError':
      return '장치 권한이 차단됐어요. 주소창의 사이트 설정에서 카메라와 마이크를 허용해 주세요.'
    case 'NotFoundError':
      return '장치를 찾지 못했어요. 연결을 확인하거나 마이크만 사용해 주세요.'
    case 'NotReadableError':
      return '장치를 열 수 없어요. 다른 앱에서 사용 중인지 확인해 주세요.'
    default:
      return '장치를 연결하지 못했어요. Chrome에서 다시 열거나 텍스트로 연습할 수 있어요.'
  }
}

export function speakTest() {
  const ctx = new AudioContext()
  const t = ctx.currentTime
  ;[523, 659, 784].forEach((freq, i) => {
    const start = t + i * 0.17
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(0.13, start + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.42)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.45)
  })
  window.setTimeout(() => void ctx.close(), 1100)
}

// Keep the camera track in the tab. Only a separate audio-only blob goes to local Whisper.
function makeRecorder(stream: MediaStream, video: boolean) {
  const candidates = video
    ? ['video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type))
  const rec = new MediaRecorder(stream, {
    mimeType,
    audioBitsPerSecond: 96000,
    ...(video ? { videoBitsPerSecond: 1_200_000 } : {}),
  })
  const chunks: Blob[] = []
  let failed = false
  const blob = new Promise<Blob | null>((resolve) => {
    rec.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data)
    }
    rec.onerror = () => {
      failed = true
      resolve(null)
    }
    rec.onstop = () =>
      resolve(
        failed || !chunks.length ? null : new Blob(chunks, { type: rec.mimeType || chunks[0].type }),
      )
  })
  rec.start()
  return () => {
    if (rec.state !== 'inactive') rec.stop()
    return blob
  }
}
export function capture(stream: MediaStream, mode: Exclude<Mode, 'text'>) {
  if (!stream.getAudioTracks().some((t) => t.readyState === 'live'))
    throw Error('마이크 연결이 끊겼어요.')
  if (mode === 'video' && !stream.getVideoTracks().some((t) => t.readyState === 'live'))
    throw Error('카메라를 확인해 주세요.')
  const stopSound = makeRecorder(new MediaStream(stream.getAudioTracks()), false)
  let stopMovie: ReturnType<typeof makeRecorder> | undefined
  try {
    if (mode === 'video') stopMovie = makeRecorder(stream, true)
  } catch (e) {
    void stopSound()
    throw e
  }
  return async (seconds: number): Promise<Take> => {
    const [sound, movie] = await Promise.all([stopSound(), stopMovie?.()])
    const clip = movie || sound
    if (!clip) throw new Error('녹화된 자료를 찾지 못했어요.')
    return {
      mode: movie ? 'video' : 'audio',
      seconds,
      text: '',
      url: URL.createObjectURL(clip),
      audio: sound || undefined,
    }
  }
}
