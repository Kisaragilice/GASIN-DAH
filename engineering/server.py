"""HTTP service solver Engineering Engine (OpenSeesPy) — antrean 1 worker.

Endpoint:
- GET  /health   status solver + antrean (tanpa menjalankan analisis)
- POST /analyze  { model rangka 2D ... } -> hasil terstruktur

Hanya satu analisis berat berjalan pada satu waktu (workers=1). Permintaan
yang datang bersamaan mengantre hingga MAX_PENDING; bila penuh ditolak 429.
Sengaja memakai pustaka standar (tanpa FastAPI/uvicorn) agar image kecil.
"""

from __future__ import annotations

import json
import os
import queue
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any

from frame_solver import LIMITATIONS, SolverInputError, UNITS, analyze_frame

HOST = os.environ.get("HOST", "0.0.0.0")
PORT = int(os.environ.get("PORT", "7000"))
MAX_PENDING = max(0, int(os.environ.get("MAX_PENDING", "4")))
REQUEST_TIMEOUT_SECONDS = max(5.0, float(os.environ.get("REQUEST_TIMEOUT_SECONDS", "180")))
MAX_BODY_BYTES = max(64 * 1024, int(os.environ.get("MAX_BODY_BYTES", str(2 * 1024 * 1024))))
WORKERS = max(1, int(os.environ.get("WORKERS", "1")))


class Job:
    def __init__(self, payload: dict[str, Any]):
        self.payload = payload
        self.event = threading.Event()
        self.result: dict[str, Any] | None = None
        self.error: Exception | None = None


class AnalysisQueue:
    """Antrean pekerjaan dengan sejumlah worker terbatas."""

    def __init__(self, workers: int = 1, max_pending: int = 4):
        self.max_pending = max_pending
        self.pending: queue.Queue[Job | None] = queue.Queue()
        self.running = 0
        self.waiting = 0
        self._lock = threading.Lock()
        self._threads = []
        for index in range(workers):
            thread = threading.Thread(target=self._run, name=f"solver-worker-{index + 1}", daemon=True)
            thread.start()
            self._threads.append(thread)

    def _run(self) -> None:
        while True:
            job = self.pending.get()
            if job is None:
                self.pending.task_done()
                return
            with self._lock:
                self.waiting -= 1
                self.running += 1
            try:
                job.result = analyze_frame(job.payload)
            except Exception as exc:  # dikirim ke handler pemanggil
                job.error = exc
            finally:
                with self._lock:
                    self.running -= 1
                job.event.set()
                self.pending.task_done()

    def stats(self) -> dict[str, Any]:
        with self._lock:
            return {
                "workers": len(self._threads),
                "running": self.running,
                "waiting": self.waiting,
                "max_pending": self.max_pending,
            }

    def submit(self, payload: dict[str, Any]) -> Job:
        job = Job(payload)
        with self._lock:
            if self.waiting >= self.max_pending:
                raise OverflowError("Antrean analisis struktur penuh")
            self.waiting += 1
        self.pending.put_nowait(job)
        return job


ANALYSIS_QUEUE: AnalysisQueue | None = None
_SOLVER_VERSION: str | None = None


def solver_version() -> str:
    global _SOLVER_VERSION
    if _SOLVER_VERSION is None:
        try:
            import openseespy.opensees as ops

            _SOLVER_VERSION = str(ops.version())
        except Exception:
            _SOLVER_VERSION = "unavailable"
    return _SOLVER_VERSION


class Handler(BaseHTTPRequestHandler):
    server_version = "GasinDahEngineeringSolver/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stderr.write("[engineering-solver] " + (fmt % args) + "\n")

    def _send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path.split("?")[0] != "/health":
            self._send_json(404, {"success": False, "error": {"code": "NOT_FOUND", "message": "Unknown path"}})
            return
        queue_stats = ANALYSIS_QUEUE.stats() if ANALYSIS_QUEUE else {}
        self._send_json(
            200,
            {
                "success": True,
                "status": "ok",
                "solver": {"name": "openseespy", "version": solver_version()},
                "queue": queue_stats,
                "limits": {
                    "max_pending": MAX_PENDING,
                    "request_timeout_seconds": REQUEST_TIMEOUT_SECONDS,
                    "workers": WORKERS,
                    "model_scope": "planar_frame_2d",
                },
                "units": UNITS,
                "limitations": LIMITATIONS,
            },
        )

    def do_POST(self) -> None:  # noqa: N802
        if self.path.split("?")[0] != "/analyze":
            self._send_json(404, {"success": False, "error": {"code": "NOT_FOUND", "message": "Unknown path"}})
            return
        try:
            length = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            length = 0
        if length <= 0:
            self._send_json(422, {"success": False, "error": {"code": "INVALID_BODY", "message": "Body JSON kosong"}})
            return
        if length > MAX_BODY_BYTES:
            self._send_json(413, {"success": False, "error": {"code": "BODY_TOO_LARGE", "message": "Body melebihi batas"}})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            self._send_json(422, {"success": False, "error": {"code": "INVALID_JSON", "message": str(exc)}})
            return

        started = time.monotonic()
        try:
            job = ANALYSIS_QUEUE.submit(payload)
        except OverflowError as exc:
            self._send_json(
                429,
                {"success": False, "error": {"code": "SOLVER_QUEUE_FULL", "message": str(exc)}},
            )
            return

        if not job.event.wait(REQUEST_TIMEOUT_SECONDS):
            # Tugas tetap dijalankan worker (tidak dibatalkan paksa), klien diberi timeout.
            self._send_json(
                504,
                {"success": False, "error": {"code": "SOLVER_TIMEOUT", "message": "Analisis melebihi batas waktu"}},
            )
            return

        if job.error is not None:
            if isinstance(job.error, SolverInputError):
                self._send_json(
                    422,
                    {
                        "success": False,
                        "error": {
                            "code": "SOLVER_INPUT_INVALID",
                            "message": str(job.error),
                            "details": job.error.details,
                        },
                    },
                )
                return
            self._send_json(
                500,
                {"success": False, "error": {"code": "SOLVER_INTERNAL", "message": str(job.error)}},
            )
            return

        result = dict(job.result or {})
        result["queue_wait_seconds"] = round(time.monotonic() - started, 3)
        self._send_json(200, result)


def main() -> None:
    global ANALYSIS_QUEUE
    ANALYSIS_QUEUE = AnalysisQueue(workers=WORKERS, max_pending=MAX_PENDING)
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    httpd.daemon_threads = True
    print(
        f"[engineering-solver] listening on {HOST}:{PORT} "
        f"(workers={WORKERS}, max_pending={MAX_PENDING}, openseespy={solver_version()})",
        flush=True,
    )
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for _ in range(WORKERS):
            ANALYSIS_QUEUE.pending.put(None)
        httpd.server_close()


if __name__ == "__main__":
    main()
