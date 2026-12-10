from http.server import BaseHTTPRequestHandler
import json
from pathlib import Path
import sys

BASE_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_DIR / "models"
REPORTS_DIR = BASE_DIR / "reports"

ALLOWED_MODEL_FILES = {
    "calibrated_thresholds.json",
    "raw_detector_scales.json",
    "robust_scales.json",
    "rules_thresholds.json",
    "seasonal_model.json",
}


def _read_json(path: Path):
    if not path.exists():
        return None
    return json.loads(path.read_text(encoding="utf-8"))


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0].rstrip("/") or "/"

        if path in ("/", "/health", "/api/health"):
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "skyguard-ai",
                    "python": sys.version.split()[0],
                    "has_results": (REPORTS_DIR / "results.json").exists(),
                    "has_models": (MODELS_DIR / "rules_thresholds.json").exists(),
                },
            )
            return

        if path == "/summary":
            results = _read_json(REPORTS_DIR / "results.json") or {}
            rules = _read_json(MODELS_DIR / "rules_thresholds.json") or {}
            full_sys = (
                results.get("headline_results", {}).get("full_system")
                if isinstance(results, dict)
                else None
            )
            self._send_json(
                200,
                {
                    "service": "skyguard-ai",
                    "test_station_hours": results.get("test_station_hours"),
                    "headline_budget_per_1000h": results.get("headline_budget_per_1000h"),
                    "full_system": full_sys,
                    "physical_ranges": rules.get("physical_ranges"),
                },
            )
            return

        if path == "/results":
            results = _read_json(REPORTS_DIR / "results.json")
            if results is None:
                self._send_json(404, {"error": "results.json not found"})
                return
            self._send_json(200, results)
            return

        if path.startswith("/models/"):
            filename = path.split("/models/", 1)[1]
            if filename not in ALLOWED_MODEL_FILES:
                self._send_json(404, {"error": "Unknown model artifact"})
                return
            data = _read_json(MODELS_DIR / filename)
            if data is None:
                self._send_json(404, {"error": f"{filename} not found"})
                return
            self._send_json(200, data)
            return

        self._send_json(404, {"error": f"Unknown route: {path}"})

    def do_POST(self):
        path = self.path.split("?", 1)[0].rstrip("/") or "/"
        if path != "/score":
            self._send_json(404, {"error": f"Unknown route: {path}"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "Invalid JSON body"})
            return

        channel = body.get("channel")
        value = body.get("value")
        if channel not in ("temperature", "pressure", "humidity") or not isinstance(value, (int, float)):
            self._send_json(
                400,
                {"error": "Expected channel ('temperature'|'pressure'|'humidity') and numeric value"},
            )
            return

        scales = _read_json(MODELS_DIR / "robust_scales.json") or {}
        rules = _read_json(MODELS_DIR / "rules_thresholds.json") or {}
        ch_scale = scales.get(channel, {"median": 0.0, "value_scale": 1.0})
        bounds = rules.get("physical_ranges", {}).get(channel, [-1e9, 1e9])
        median = float(ch_scale.get("median", 0.0))
        scale = max(float(ch_scale.get("value_scale", 1.0)), 1e-6)
        robust_z = (float(value) - median) / scale
        in_range = float(bounds[0]) <= float(value) <= float(bounds[1])

        self._send_json(
            200,
            {
                "channel": channel,
                "value": float(value),
                "robust_z": round(robust_z, 4),
                "in_physical_range": in_range,
                "physical_bounds": bounds,
            },
        )
