import unittest

from fastapi.testclient import TestClient

from assistant import report
from assistant.facts import earthquake_facts, emergency_facts, render_digest
from assistant.guard import check_text
from assistant.llm import AssistantUnavailable, FakeLLM
from assistant.routes import get_llm
from main import app
from seismic.impact import simulate_earthquake

BUILDINGS = [
    {"latitude": 44.43, "longitude": 26.10, "risk_class": "Rs1", "year_built": "1930", "sector": "Sector 1"},
    {"latitude": 44.44, "longitude": 26.11, "risk_class": "Rs3", "year_built": "1990", "sector": "Sector 2"},
]


def facts():
    return earthquake_facts(simulate_earthquake(7.0, "vrancea", BUILDINGS, "en"))


def good(facts_):
    return {
        "headline": "Scenario overview",
        "summary": f"The scenario has {facts_['scenario.magnitude']} magnitude.",
        "findings": [],
        "recommendations": ["Review the results."],
    }


class ReportTests(unittest.TestCase):
    def setUp(self):
        report.clear_cache()
        self.facts = facts()

    def test_facts_contain_aggregates(self):
        self.assertIn("buildings.critical_share_pct", self.facts)
        self.assertIn("distance_km.median", self.facts)
        self.assertIn("scenario.magnitude", render_digest(self.facts))

    def test_guard_flags_unknown_number(self):
        self.assertTrue(check_text(["There are 987654 buildings."], self.facts))
        self.assertEqual(check_text(["Magnitude 7.0 scenario."], self.facts), [])

    def test_ai_report_with_caveat(self):
        llm = FakeLLM([good(self.facts)])
        result = report.generate_report("earthquake", self.facts, "en", llm)
        self.assertEqual(result["source"], "ai")
        self.assertTrue(result["caveats"])

    def test_retry_then_ok(self):
        bad = {**good(self.facts), "summary": "Exactly 987654 buildings fail."}
        llm = FakeLLM([bad, good(self.facts)])
        result = report.generate_report("earthquake", self.facts, "en", llm)
        self.assertEqual(result["source"], "ai")
        self.assertEqual(len(llm.calls), 2)

    def test_fallback_to_template(self):
        bad = {**good(self.facts), "summary": "Exactly 987654 buildings fail."}
        result = report.generate_report(
            "earthquake", self.facts, "en", FakeLLM([bad, bad]),
            template=lambda: {"headline": "T", "summary": "S", "findings": [], "recommendations": []},
        )
        self.assertEqual(result["source"], "template")
        self.assertEqual(result["reason"], "number_guard")
        self.assertTrue(result["caveats"])

    def test_cache_hit_and_language(self):
        llm = FakeLLM([good(self.facts), good(self.facts)])
        report.generate_report("earthquake", self.facts, "en", llm)
        report.generate_report("earthquake", self.facts, "en", llm)
        self.assertEqual(len(llm.calls), 1)
        ro = report.generate_report("earthquake", self.facts, "ro", llm)
        self.assertEqual(len(llm.calls), 2)
        self.assertEqual(ro["lang"], "ro")
        self.assertIn("euristic", ro["caveats"][0])

    def test_unavailable_propagates(self):
        with self.assertRaises(AssistantUnavailable):
            report.generate_report(
                "earthquake", self.facts, "en", FakeLLM([AssistantUnavailable("timeout")])
            )

    def test_traffic_and_environment_facts_and_templates(self):
        from assistant.facts import environment_facts, traffic_facts
        from assistant.templates import facts_template
        from environment.model import simulate_environment
        from traffic.service import simulate_traffic

        traffic = traffic_facts(simulate_traffic(8))
        self.assertIn("traffic.after.averageSpeedKmh", traffic)
        env = environment_facts(
            simulate_environment(8, [], {"speedKmh": 10, "directionDeg": 90}, None)
        )
        self.assertIn("dispersion.available", env)
        for module, module_facts in (("traffic", traffic), ("environment", env)):
            report.clear_cache()
            bad = {"headline": "h", "summary": "Exactly 987654 things.", "findings": [], "recommendations": []}
            result = report.generate_report(module, module_facts, "ro", FakeLLM([bad, bad]))
            self.assertEqual(result["source"], "template")
            self.assertEqual(result["headline"], facts_template(module, module_facts, "ro")["headline"])
            self.assertTrue(result["caveats"])

    def test_endpoint_503_without_key(self):
        app.dependency_overrides[get_llm] = lambda: FakeLLM([AssistantUnavailable("missing_api_key")])
        try:
            response = TestClient(app).post(
                "/assistant/report/earthquake", json={"buildings": BUILDINGS, "lang": "en"}
            )
        finally:
            app.dependency_overrides.clear()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"]["error"], "assistant_unavailable")

    def test_emergency_vulnerability_facts_and_number_guard(self):
        payload = {"mode": "vulnerability", "metric": "combined", "hour": 8, "lang": "ro",
                   "counts": {"good": 2, "high": 1, "missing": 1},
                   "travelTimes": {"hospital": [300, 420], "fireStation": [600]}}
        digest = emergency_facts(payload)
        self.assertEqual(digest["cells.missing.share_pct"], 25)
        self.assertEqual(digest["access.hospital.median_minutes"], 6)
        render = {"headline": "Accesibilitate", "summary": "Există 987654 celule.",
                  "findings": [], "recommendations": []}
        app.dependency_overrides[get_llm] = lambda: FakeLLM([render, render])
        try:
            response = TestClient(app).post("/assistant/report/emergency", json=payload)
        finally:
            app.dependency_overrides.pop(get_llm)
        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["source"], "template")
        self.assertEqual(result["reason"], "number_guard")
        self.assertIn("4 celule", result["summary"])
        self.assertIn("dispecerizare", result["caveats"][0])

    def test_emergency_route_report_preserves_unavailable_status(self):
        digest = emergency_facts({"mode": "routes", "hour": 8,
                                  "hospital": {"status": "available", "seconds": 450, "distanceM": 2410},
                                  "fireStation": {"status": "inaccessible"}})
        draft = {"headline": "Emergency route", "summary": "The hospital drive is estimated at 7.5 minutes.",
                 "findings": ["The fire station route is inaccessible."], "recommendations": []}
        result = report.generate_report("emergency", digest, "en", FakeLLM([draft]))
        self.assertEqual(result["source"], "ai")
        self.assertEqual(digest["route.hospital.distance_km"], 2.41)
        self.assertNotIn("route.fireStation.minutes", digest)


if __name__ == "__main__":
    unittest.main()
