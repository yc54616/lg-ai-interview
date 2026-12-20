import asyncio
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field

import speech
from grader import MESSAGES, codex_status, evaluate

ROOT = Path(__file__).resolve().parent
SETS = json.loads((ROOT / "questions.json").read_text())
QUESTIONS = {q["id"]: q for group in SETS for q in group["questions"]}
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
grading = asyncio.Lock()
listening = asyncio.Lock()


@app.middleware("http")
async def local_only(request: Request, next_handler):
    # Require a same-origin page for stateful work. No cross-origin preflight is accepted.
    host = request.headers.get("host", "")
    if host.split(":")[0] not in {"localhost", "127.0.0.1"}:
        return JSONResponse({"detail": "로컬에서만 열 수 있어요."}, 403)
    if request.method not in {"GET", "HEAD"}:
        origin = request.headers.get("origin", "")
        if (
            request.method != "POST"
            or request.headers.get("x-rehearsal") != "1"
            or (origin and urlsplit(origin).netloc != host)
        ):
            return JSONResponse({"detail": "이 페이지에서 접근할 수 없어요."}, 403)
        size = request.headers.get("content-length", "")
        limit = 10_000_000 if request.url.path == "/api/transcribe" else 32_000
        if not size.isdecimal() or int(size) > limit:
            return JSONResponse({"detail": "입력 용량을 확인해 주세요."}, 413)
    response = await next_handler(request)
    response.headers["Cache-Control"] = (
        "no-store"
        if not request.url.path.startswith("/assets/")
        else "private, max-age=86400"
    )
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers["Permissions-Policy"] = (
        "camera=(self), microphone=(self), geolocation=()"
    )
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    question_id: str = Field(max_length=20)
    answer: str = Field(min_length=1, max_length=4500)


@app.get("/api/status")
def status():
    state = codex_status()
    return {
        "codex": state == "ready",
        "codexState": state,
        "codexHint": MESSAGES.get(state, ""),
        "speech": speech.is_ready(),
    }


@app.post("/api/transcribe")
async def transcribe(request: Request):
    if not request.headers.get("content-type", "").startswith("audio/"):
        raise HTTPException(415, "음성 파일만 처리할 수 있어요.")
    if listening.locked():
        raise HTTPException(429, "이미 받아쓰는 중이에요. 잠시 후 다시 시도해 주세요.")
    async with listening:
        data = await request.body()
        try:
            return {"text": await asyncio.to_thread(speech.transcribe, data)}
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        except Exception as exc:
            raise HTTPException(
                503,
                "받아쓰기를 마치지 못했어요. 녹화를 재생하며 직접 입력할 수 있어요.",
            ) from exc


@app.post("/api/evaluate")
async def grade(attempt: Answer, request: Request):
    question = QUESTIONS.get(attempt.question_id)
    if question is None:
        raise HTTPException(404, "연습 문항을 찾지 못했어요.")
    if grading.locked():
        raise HTTPException(
            429, "다른 답변을 평가하고 있어요. 잠시 후 다시 시도해 주세요."
        )
    async with grading:
        task = asyncio.create_task(evaluate(question, attempt.answer))
        try:
            while not task.done():
                await asyncio.wait({task}, timeout=0.6)
                if await request.is_disconnected():
                    raise HTTPException(499, "요청을 취소했어요.")
            return await task
        except (OSError, RuntimeError) as exc:
            raise HTTPException(
                503,
                str(exc)
                if isinstance(exc, RuntimeError)
                else "AI 평가를 실행할 수 없어요.",
            ) from exc
        finally:
            if not task.done():
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)


app.mount(
    "/", StaticFiles(directory=ROOT / "dist", html=True, check_dir=False), name="ui"
)
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        app, host="127.0.0.1", port=int(os.getenv("PORT", "8765")), access_log=False
    )
