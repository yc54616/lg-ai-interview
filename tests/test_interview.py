import io
import subprocess
import unittest
import wave
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

from grader import Feedback, codex_status, scrub
from server import QUESTIONS, ROOT, SETS, app

HEADERS = {"X-Rehearsal": "1"}
VALID = {
    "accuracy": 34,
    "relevance": 17,
    "structure": 16,
    "application": 8,
    "clarity": 9,
    "strength": "목적을 분명히 밝혔습니다.",
    "fix": "대응 우선순위를 설명하세요.",
    "rewrite": "악성 여부와 피해 범위를 확인하겠습니다.",
    "tip": "결론부터 답하세요.",
}


class InterviewTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app, base_url="http://127.0.0.1:8765")

    def test_status_missing_cli(self):
        with patch("grader.codex_command", return_value=[]):
            response = self.client.get("/api/status")
        self.assertEqual(response.json()["codexState"], "missing")
        self.assertFalse(response.json()["codex"])

    @patch("grader.codex_command", return_value=["codex"])
    @patch("grader.subprocess.run")
    def test_status_checks_auth_without_inference(self, run, _command):
        opts = b"--output-schema --output-last-message --ephemeral --ignore-user-config"
        for status, expected in ((0, "ready"), (1, "signed_out")):
            run.side_effect = [
                subprocess.CompletedProcess([], 0, opts, b""),
                subprocess.CompletedProcess(
                    [], status, b"private login information", b""
                ),
            ]
            with patch("speech.is_ready", return_value=True):
                response = self.client.get("/api/status")
            self.assertEqual(response.json()["codexState"], expected)
            self.assertEqual(response.json()["codex"], status == 0)
            self.assertNotIn("private login information", response.text)
            self.assertEqual(
                run.call_args_list[-2].args[0], ["codex", "exec", "--help"]
            )
            self.assertEqual(
                run.call_args_list[-1].args[0], ["codex", "login", "status"]
            )

    @patch("grader.codex_command", return_value=["codex"])
    @patch("grader.subprocess.run")
    def test_status_unsupported_or_timed_out(self, run, _command):
        run.return_value = subprocess.CompletedProcess([], 0, b"unsupported", b"")
        self.assertEqual(codex_status(), "outdated")
        run.side_effect = subprocess.TimeoutExpired("codex", 5)
        self.assertEqual(codex_status(), "unavailable")

    def test_sets_match_audio(self):
        self.assertEqual([len(s["questions"]) for s in SETS], [5] * 15)
        self.assertEqual(len(QUESTIONS), 75)
        self.assertEqual(len({q["text"] for q in QUESTIONS.values()}), 75)
        audio = ROOT / "public/questions"
        self.assertEqual({mp3.stem for mp3 in audio.glob("*.mp3")}, set(QUESTIONS))
        for k in QUESTIONS:
            self.assertGreater((audio / (k + ".mp3")).stat().st_size, 1500)

    def test_chapters_follow_existing_sets(self):
        # Browser history stores the set index. Existing sets must stay in order.
        for group, prefix in zip(SETS[:5], ["past", "a", "b", "c", "d"]):
            self.assertEqual(
                [q["id"] for q in group["questions"]],
                [f"{prefix}-{n}" for n in range(1, 6)],
            )
        for chapter, group in enumerate(SETS[5:], 1):
            self.assertTrue(group["title"].startswith(f"{chapter}장"))
            for q in group["questions"]:
                self.assertRegex(q["section"], rf"^{chapter}\.\d+$")
                self.assertTrue(q["guide"].strip() and q["label"].strip())

    def test_refuses_cross_site_requests(self):
        for headers in (
            {},
            dict(HEADERS, origin="https://example.org"),
            dict(HEADERS, host="example.org"),
        ):
            r = self.client.post(
                "/api/evaluate",
                headers=headers,
                json={"question_id": "past-1", "answer": "답변"},
            )
            self.assertEqual(r.status_code, 403)

    def test_no_blank_or_custom_question(self):
        for q, answer, code in [
            ("past-1", " ", 422),
            ("arbitrary", "내용", 404),
            ("past-1", "가" * 4501, 422),
        ]:
            r = self.client.post(
                "/api/evaluate",
                headers=HEADERS,
                json={"question_id": q, "answer": answer},
            )
            self.assertEqual(r.status_code, code)

    def test_scrub(self):
        self.assertEqual(
            scrub("예시 https://example.com/?private=test a@example.org 010-0000-0000"),
            "예시 [주소] [이메일] [연락처]",
        )
        self.assertNotIn("abcdef123", scrub("응시 코드 abcdef123"))

    def test_score_bounds(self):
        with self.assertRaises(ValidationError):
            Feedback(**{**VALID, "application": 11})

    def test_silent_audio_skips_transcription(self):
        b = io.BytesIO()
        with wave.open(b, "wb") as w:
            w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
            w.writeframes(b"\0" * 32000)
        with patch("speech.load") as load:
            r = self.client.post(
                "/api/transcribe",
                headers={**HEADERS, "Content-Type": "audio/wav"},
                content=b.getvalue(),
            )
            self.assertEqual(r.status_code, 422)
            load.assert_not_called()

    def test_no_video_uploads(self):
        r = self.client.post(
            "/api/transcribe",
            headers={**HEADERS, "Content-Type": "video/webm"},
            content=b"video",
        )
        self.assertEqual(r.status_code, 415)

    def test_feedback_endpoint(self):
        with patch(
            "server.evaluate", new_callable=AsyncMock, return_value=Feedback(**VALID)
        ) as grade:
            for question_id in ("past-1", "ch01-2", "ch10-5"):
                grade.reset_mock()
                r = self.client.post(
                    "/api/evaluate",
                    headers=HEADERS,
                    json={"question_id": question_id, "answer": "제 답변입니다."},
                )
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.json(), VALID)
                grade.assert_awaited_once_with(QUESTIONS[question_id], "제 답변입니다.")

    def test_graceful_failure(self):
        with patch(
            "server.evaluate",
            new_callable=AsyncMock,
            side_effect=RuntimeError("연결 오류"),
        ):
            r = self.client.post(
                "/api/evaluate",
                headers=HEADERS,
                json={"question_id": "past-2", "answer": "설명입니다."},
            )
            self.assertEqual(r.status_code, 503)
            self.assertEqual(r.json()["detail"], "연결 오류")
