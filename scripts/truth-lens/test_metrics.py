"""Unit tests for metrics on *constructed rank lists* (fixtures for the math, not fake SERPs)."""

from __future__ import annotations

import math
import unittest

from classify import classify_url
from metrics import (
    canonicalize_url,
    domain_diversity,
    jaccard,
    pairwise_metrics,
    rbo_extrapolated,
    registrable_host,
    buried_vs_top,
)
from session import RejectAllCookies, resolve_egress
from http.cookiejar import CookieJar


class CanonicalizeTests(unittest.TestCase):
    def test_strips_www_slash_and_utm(self):
        a = canonicalize_url("https://WWW.Example.com/Path/?utm_source=x&b=2&a=1")
        b = canonicalize_url("https://example.com/Path?a=1&b=2")
        self.assertEqual(a, b)

    def test_registrable_uk(self):
        self.assertEqual(registrable_host("https://www.cam.ac.uk/page"), "cam.ac.uk")
        self.assertEqual(registrable_host("https://news.bbc.co.uk/2/hi"), "bbc.co.uk")
        self.assertEqual(registrable_host("https://arxiv.org/abs/1"), "arxiv.org")


class JaccardTests(unittest.TestCase):
    def test_identical(self):
        self.assertEqual(jaccard(["a", "b"], ["a", "b"]), 1.0)

    def test_disjoint(self):
        self.assertEqual(jaccard(["a"], ["b"]), 0.0)

    def test_partial(self):
        self.assertAlmostEqual(jaccard(["a", "b", "c"], ["c", "d"]), 1 / 4)


class RboTests(unittest.TestCase):
    def test_identical_is_one(self):
        lst = ["a", "b", "c", "d", "e"]
        got = rbo_extrapolated(lst, lst, p=0.9)
        self.assertAlmostEqual(got["rbo"], 1.0, places=6)
        # Residual is the unevaluated tail mass p^k assigned by extrapolation,
        # not disagreement: identical finite lists still have residual p^len.
        self.assertAlmostEqual(got["residual"], 0.9 ** 5, places=6)
        self.assertAlmostEqual(got["rbo_min"] + got["residual"], got["rbo"], places=6)

    def test_disjoint_near_zero(self):
        a = [f"s{i}" for i in range(10)]
        b = [f"t{i}" for i in range(10)]
        got = rbo_extrapolated(a, b, p=0.9)
        self.assertAlmostEqual(got["rbo"], 0.0, places=6)

    def test_empty_both(self):
        self.assertEqual(rbo_extrapolated([], [], p=0.9)["rbo"], 1.0)

    def test_one_empty(self):
        self.assertEqual(rbo_extrapolated(["a"], [], p=0.9)["rbo"], 0.0)

    def test_symmetric(self):
        a = ["x", "y", "z"]
        b = ["y", "x", "w"]
        self.assertEqual(rbo_extrapolated(a, b, p=0.9)["rbo"], rbo_extrapolated(b, a, p=0.9)["rbo"])

    def test_top_weighting(self):
        base = ["a", "b", "c", "d", "e"]
        swap_top = ["b", "a", "c", "d", "e"]
        swap_bottom = ["a", "b", "c", "e", "d"]
        r_top = rbo_extrapolated(base, swap_top, p=0.9)["rbo"]
        r_bot = rbo_extrapolated(base, swap_bottom, p=0.9)["rbo"]
        self.assertLess(r_top, r_bot)

    def test_known_numeric_prefix(self):
        # Manual prefix: lists [a,b] vs [a,c], p=0.9
        # d=1: A=1/1=1; d=2: A=1/2=0.5
        # rbo_min = 0.1 * (1 * 1 + 0.5 * 0.9) = 0.1 * 1.45 = 0.145
        # rbo_ext = 0.145 + 0.5 * 0.9^2 = 0.145 + 0.405 = 0.550
        got = rbo_extrapolated(["a", "b"], ["a", "c"], p=0.9)
        self.assertAlmostEqual(got["rbo_min"], 0.145, places=6)
        self.assertAlmostEqual(got["rbo"], 0.550, places=6)


class DiversityAndDiffsTests(unittest.TestCase):
    def test_diversity_unique(self):
        urls = ["https://a.edu/1", "https://b.edu/2", "https://c.edu/3"]
        d = domain_diversity(urls)
        self.assertEqual(d["unique_domains"], 3)
        self.assertAlmostEqual(d["unique_ratio"], 1.0)
        self.assertAlmostEqual(d["shannon_entropy_bits"], math.log2(3), places=4)

    def test_buried(self):
        a = {"https://x.example/p": 1, "https://y.example/p": 2}
        b = {"https://x.example/p": 15, "https://z.example/p": 1}
        diffs = buried_vs_top(a, b, engine_a="A", engine_b="B")
        statuses = {(d["url"], d["in"], d["status"]) for d in diffs}
        self.assertIn(("https://x.example/p", "A", "buried"), statuses)
        self.assertIn(("https://y.example/p", "A", "missing"), statuses)
        self.assertIn(("https://z.example/p", "B", "missing"), statuses)


class ClassifyTests(unittest.TestCase):
    def test_arxiv_academic(self):
        info = classify_url("https://arxiv.org/abs/1234.5678")
        self.assertIn("academic", info["tags"])
        self.assertTrue(info["heuristic"])

    def test_gov_primary(self):
        info = classify_url("https://www.nist.gov/publications/foo")
        self.assertIn("primary", info["tags"])

    def test_unknown(self):
        info = classify_url("https://totally-unknown-zz.test/page")
        self.assertEqual(info["tags"], ["unknown"])


class CookiePolicyTests(unittest.TestCase):
    def test_rejects_all(self):
        jar = CookieJar()
        jar.set_policy(RejectAllCookies())
        # Policy itself must refuse.
        self.assertFalse(RejectAllCookies().set_ok(None, None))  # type: ignore[arg-type]


class EgressTests(unittest.TestCase):
    def test_default_direct(self):
        import os
        # Isolate from whatever the parent environment has.
        old = {k: os.environ.get(k) for k in ("TRUTH_LENS_EGRESS", "S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY", "HTTPS_PROXY", "HTTP_PROXY")}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            cfg = resolve_egress()
            self.assertEqual(cfg["mode"], "direct")
            self.assertEqual(cfg["route"], "direct")
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_fail_closed_without_proxy(self):
        import os
        from session import EgressBlockedError
        old = {k: os.environ.get(k) for k in ("TRUTH_LENS_EGRESS", "S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY", "HTTPS_PROXY", "HTTP_PROXY")}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            os.environ["TRUTH_LENS_EGRESS"] = "tor"
            with self.assertRaises(EgressBlockedError):
                resolve_egress()
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


class PairwiseTests(unittest.TestCase):
    def test_two_lists(self):
        got = pairwise_metrics({"A": ["u1", "u2", "u3"], "B": ["u1", "u9"]})
        self.assertEqual(len(got["pairs"]), 1)
        self.assertEqual(got["pairs"][0]["jaccard_all"], round(1 / 4, 4))



class ProfileAndSocksTests(unittest.TestCase):
    def test_default_profile_is_research(self):
        from session import resolve_profile, DEFAULT_UA
        import os
        os.environ.pop("TRUTH_LENS_PROFILE", None)
        prof = resolve_profile()
        self.assertEqual(prof["id"], "research")
        self.assertEqual(prof["user_agent"], DEFAULT_UA)
        self.assertIsNone(prof["viewport"])

    def test_uniform_profile_is_static(self):
        from session import resolve_profile, TOR_BROWSER_UNIFORM_UA
        a = resolve_profile("tor-browser-uniform")
        b = resolve_profile("tor-browser-uniform")
        self.assertEqual(a["user_agent"], TOR_BROWSER_UNIFORM_UA)
        self.assertEqual(a["user_agent"], b["user_agent"])
        self.assertEqual(a["viewport"], {"width": 1000, "height": 1000})

    def test_unknown_profile(self):
        from session import resolve_profile
        with self.assertRaises(ValueError):
            resolve_profile("steal-a-real-user")

    def test_compartments_are_unique_and_local(self):
        from session import new_compartment, resolve_profile
        c1 = new_compartment(resolve_profile("research"))
        c2 = new_compartment(resolve_profile("research"))
        self.assertNotEqual(c1["compartment_id"], c2["compartment_id"])
        self.assertFalse(c1["uuid_sent_to_engine"])

    def test_socks_without_library_fails_closed(self):
        import os
        from session import resolve_egress, EgressBlockedError, _socks_library_available
        old = {k: os.environ.get(k) for k in (
            "TRUTH_LENS_EGRESS", "S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY",
            "TRUTH_LENS_PROXY", "S3V3N_TOR_SOCKS", "HTTPS_PROXY", "HTTP_PROXY",
            "TRUTH_LENS_EXIT_REGION", "TRUTH_LENS_EXITS_JSON", "TRUTH_LENS_EXITS_FILE",
        )}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            os.environ["TRUTH_LENS_EGRESS"] = "tor"
            os.environ["TRUTH_LENS_PROXY"] = "socks5h://127.0.0.1:9050"
            if _socks_library_available():
                cfg = resolve_egress()
                self.assertEqual(cfg["mode"], "tor")
                self.assertTrue(cfg["proxy_configured"])
            else:
                with self.assertRaises(EgressBlockedError) as ctx:
                    resolve_egress()
                self.assertIn("PySocks", str(ctx.exception))
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_region_without_map_fails_closed(self):
        import os
        from session import resolve_egress, EgressBlockedError
        old = {k: os.environ.get(k) for k in (
            "TRUTH_LENS_EGRESS", "S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY",
            "TRUTH_LENS_PROXY", "S3V3N_TOR_SOCKS", "HTTPS_PROXY", "HTTP_PROXY",
            "TRUTH_LENS_EXIT_REGION", "TRUTH_LENS_EXITS_JSON", "TRUTH_LENS_EXITS_FILE",
        )}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            os.environ["TRUTH_LENS_EGRESS"] = "socks"
            os.environ["TRUTH_LENS_EXIT_REGION"] = "de"
            with self.assertRaises(EgressBlockedError) as ctx:
                resolve_egress()
            self.assertIn("de", str(ctx.exception))
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_region_plus_direct_fails_closed(self):
        import os
        from session import resolve_egress, EgressBlockedError
        old = {k: os.environ.get(k) for k in (
            "TRUTH_LENS_EGRESS", "TRUTH_LENS_EXIT_REGION", "TRUTH_LENS_EXITS_JSON",
            "S3V3N_EGRESS_MODE", "S3V3N_HTTP_PROXY", "TRUTH_LENS_PROXY",
        )}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            os.environ["TRUTH_LENS_EXIT_REGION"] = "us"
            os.environ["TRUTH_LENS_EXITS_JSON"] = '{"us": "http://127.0.0.1:8118"}'
            with self.assertRaises(EgressBlockedError):
                resolve_egress()  # default mode direct
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v

    def test_session_does_not_send_compartment_header(self):
        from session import new_session, new_compartment, resolve_profile, resolve_egress
        import os
        old = {k: os.environ.get(k) for k in ("TRUTH_LENS_EGRESS", "S3V3N_HTTP_PROXY", "TRUTH_LENS_PROXY")}
        try:
            for k in list(old):
                os.environ.pop(k, None)
            egress = resolve_egress()
            comp = new_compartment(resolve_profile("research"))
            sess = new_session(None, egress, comp)
            keys = {k.lower() for k in sess.headers}
            self.assertNotIn("x-compartment-id", keys)
            self.assertNotIn("x-client-id", keys)
            self.assertFalse(any(comp["compartment_id"] in str(v) for v in sess.headers.values()))
            sess.close()
        finally:
            for k, v in old.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v


class SteeringTests(unittest.TestCase):
    def test_compare_cells_challenge_delta(self):
        from steering import compare_cells
        a = {
            "query": "x",
            "engines": [
                {"engine": "e", "status": "ok", "http_status": 200, "results": [{"url": "https://a.example/1"}, {"url": "https://a.example/2"}]}
            ],
        }
        b = {
            "query": "x",
            "engines": [
                {"engine": "e", "status": "blocked", "http_status": 202, "reason": "captcha", "results": []}
            ],
        }
        got = compare_cells(a, b, "direct", "tor")
        self.assertEqual(got["challenge_delta"], 1)
        self.assertEqual(got["result_total"]["direct"], 2)
        self.assertEqual(got["result_total"]["tor"], 0)

class MotiveAndInsightTests(unittest.TestCase):
    def test_affiliate_is_ad_seo(self):
        from motive import motive_for
        m = motive_for("https://shop.example.com/p?aff=123", "Buy now", "")
        self.assertIn("ad-seo", m["motive_tags"])
        self.assertTrue(m["heuristic"])
        self.assertFalse(m["page_fetch_used"])

    def test_arxiv_is_institutional(self):
        from motive import motive_for
        m = motive_for("https://arxiv.org/abs/1234.5678", "A paper", "")
        self.assertIn("institutional", m["motive_tags"])

    def test_parroting_titles(self):
        from motive import title_parroting
        flags = title_parroting({
            "a": [{"title": "The Secret History of the Labrys", "url": "https://one.example/x"}],
            "b": [{"title": "The Secret History of the Labrys", "url": "https://two.example/y"}],
        })
        self.assertEqual(len(flags), 1)
        self.assertEqual(len(flags[0]["distinct_domains"]), 2)

    def test_buried_gem_only_in_marginalia(self):
        from insights import buried_gems
        engines = [
            {"engine": "marginalia", "status": "ok", "results": [{"rank": 1, "url": "https://arxiv.org/abs/99", "title": "Paper"}]},
            {"engine": "wikipedia", "status": "ok", "results": [{"rank": 1, "url": "https://en.wikipedia.org/wiki/X", "title": "X"}]},
        ]
        gems = buried_gems(engines)
        urls = [g["url"] for g in gems]
        self.assertIn("https://arxiv.org/abs/99", urls)
        gem = next(g for g in gems if "arxiv" in g["url"])
        self.assertTrue(gem["only_in_small_index"] or gem["outside_others_top"])

    def test_followups_exist(self):
        from insights import followups, buried_gems
        engines = [
            {"engine": "marginalia", "status": "ok", "results": [{"rank": 8, "url": "https://arxiv.org/abs/99", "title": "Cave acoustics at Newgrange"}]},
            {"engine": "wikipedia", "status": "ok", "results": [{"rank": 1, "url": "https://en.wikipedia.org/wiki/Foo", "title": "Foo"}]},
        ]
        qs = followups("Newgrange 110 Hz acoustics", engines, buried_gems(engines), [])
        self.assertTrue(qs)
        self.assertTrue(any("site:" in (x["question"] or "") or x["kind"] == "buried-gem" for x in qs))

    def test_drift_flags_list_change(self):
        from drift import compare_to_baseline
        baseline = {"started_at": "before", "cells": [{"query": "q", "lists": {"marginalia": ["https://a.example/1", "https://a.example/2"]}, "statuses": {"marginalia": "ok"}}]}
        run = {"started_at": "after", "queries": [{"query": "q", "engines": [{"engine": "marginalia", "status": "ok", "results": [{"url": "https://b.example/9"}, {"url": "https://b.example/8"}]}]}]}
        got = compare_to_baseline(run, baseline)
        self.assertTrue(any(f.get("flag") == "rank-drift" for f in got["flags"]))

    def test_ledger_and_graph_roundtrip(self):
        import tempfile
        from pathlib import Path
        from ledger import append, entry
        from graph import load, merge, save
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "ledger.jsonl"
            append(path, [entry("q", prediction="academic first", test={"engines": ["wikipedia"]}, result={"n": 1}, next_questions=[], when="now")])
            self.assertTrue(path.read_text().startswith("{"))
            board = merge(load(Path(d) / "board.json"), {"started_at": "t0", "finished_at": "t1", "queries": [{"query": "q", "engines": [{"engine": "wikipedia", "status": "ok", "kind": "encyclopedia", "results": [{"rank": 1, "url": "https://en.wikipedia.org/wiki/Q", "title": "Q"}]}]}]}, {"q": {"tag": "DOCUMENTED", "note": "x"}})
            save(Path(d) / "board.json", board)
            types = {n["type"] for n in board["nodes"]}
            self.assertIn("claim", types)
            tagged = next(n for n in board["nodes"] if n["id"] == "query:q")
            self.assertEqual(tagged["truth_tag"], "DOCUMENTED")


class OperatorsAndLlmTests(unittest.TestCase):
    def test_recipes_include_site_and_phrase(self):
        from operators import expand
        rec = expand("Schumann resonance frequency")
        intents = {r["intent"] for r in rec}
        queries = [r["query"] for r in rec]
        self.assertIn("institutional-edu", intents)
        self.assertIn("exact-phrase", intents)
        self.assertTrue(any(q.startswith('"') and q.endswith('"') for q in queries))
        self.assertTrue(any("site:.edu" in q for q in queries))

    def test_empty_query_no_recipes(self):
        from operators import expand
        self.assertEqual(expand("  "), [])

    def test_default_backend_is_none(self):
        import os
        from llm import resolve_backend, complete
        os.environ.pop("TRUTH_LENS_LLM", None)
        cfg = resolve_backend()
        self.assertEqual(cfg["id"], "none")
        got = complete([{"role": "user", "content": "hi"}], backend=cfg)
        self.assertIn(got["status"], {"disabled", "skipped"})
        self.assertIsNone(got["text"])

    def test_openai_without_key_is_skipped(self):
        import os
        from llm import resolve_backend
        old = os.environ.get("OPENAI_API_KEY")
        os.environ.pop("OPENAI_API_KEY", None)
        os.environ.pop("TRUTH_LENS_OPENAI_API_KEY", None)
        try:
            cfg = resolve_backend("openai")
            self.assertEqual(cfg["status"], "skipped")
        finally:
            if old is not None:
                os.environ["OPENAI_API_KEY"] = old



class ManualIngestTests(unittest.TestCase):
    def test_shape_a_and_csv_and_ignore_example(self):
        import tempfile
        from pathlib import Path
        from manual_ingest import load_manual_dir, merge_into_run, parse_json_payload, parse_csv

        shape_a = {
            "source": "manual-capture",
            "engine": "google",
            "queries": [
                {
                    "query": "Minoan labrys meaning",
                    "results": [
                        {"rank": 1, "url": "https://en.wikipedia.org/wiki/Labrys", "title": "Labrys"},
                        {"rank": 2, "url": "https://example.com/ad", "title": "Buy axes", "is_ad": True},
                    ],
                }
            ],
        }
        rows = parse_json_payload(shape_a)
        self.assertEqual(len(rows), 2)
        self.assertTrue(rows[1]["is_ad"])
        csv_rows = parse_csv(
            "query,engine,rank,url,title\n"
            "Project Serpo,google,1,https://en.wikipedia.org/wiki/UFO,UFO conspiracy theories\n"
        )
        self.assertEqual(csv_rows[0]["engine"], "google")
        self.assertEqual(csv_rows[0]["rank"], 1)

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            (root / "google.json").write_text(__import__("json").dumps(shape_a), encoding="utf-8")
            (root / "example.json").write_text(__import__("json").dumps(shape_a), encoding="utf-8")
            loaded = load_manual_dir(root)
            # example.json ignored
            self.assertEqual(len(loaded), 2)
            run = {
                "queries": [
                    {
                        "query": "Minoan labrys meaning",
                        "engines": [
                            {
                                "engine": "wikipedia",
                                "status": "ok",
                                "results": [{"rank": 1, "url": "https://en.wikipedia.org/wiki/Labrys", "title": "Labrys", "snippet": "", "is_ad": False}],
                            }
                        ],
                    }
                ]
            }
            merged = merge_into_run(run, loaded)
            engines = [e["engine"] for e in merged["queries"][0]["engines"]]
            self.assertIn("google", engines)
            self.assertIn("wikipedia", engines)
            goog = next(e for e in merged["queries"][0]["engines"] if e["engine"] == "google")
            self.assertEqual(goog["source"], "manual-capture")
            self.assertEqual(goog["ads_count"], 1)
            self.assertEqual(merged["manual_ingest"]["matched_queries"], ["minoan labrys meaning"])

    def test_flat_list_shape_b(self):
        from manual_ingest import parse_json_payload
        rows = parse_json_payload([
            {"query": "Q", "engine": "google", "rank": 1, "url": "https://a.example/", "title": "A"},
            {"query": "Q", "engine": "google", "rank": 2, "url": "https://b.example/", "title": "B"},
        ])
        self.assertEqual([r["url"] for r in rows], ["https://a.example/", "https://b.example/"])



    def test_shape_c_organic_domain_only(self):
        from manual_ingest import parse_json_payload
        rows = parse_json_payload({
            "captured": "test",
            "results": [
                {
                    "query": "Minoan labrys meaning",
                    "engine": "google",
                    "status": "ok",
                    "organic": [{"rank": 1, "domain": "en.wikipedia.org"}, {"rank": 4, "domain": "youtube(video)"}],
                    "ads": [{"domain": "theschumann.com"}],
                }
            ],
        })
        self.assertEqual(rows[0]["url"], "https://en.wikipedia.org/")
        self.assertEqual(rows[0]["extra"]["url_precision"], "host")
        self.assertEqual(rows[1]["url"], "https://youtube.com/")
        self.assertEqual(rows[1]["extra"]["url_precision"], "alias")
        self.assertTrue(rows[2]["is_ad"])
        self.assertEqual(rows[2]["url"], "https://theschumann.com/")

class GoogleCseSkipTests(unittest.TestCase):
    def test_skips_without_keys(self):
        import os
        from engines import search_google_cse
        from session import resolve_egress
        env = {k: os.environ.pop(k) for k in ("GOOGLE_CSE_KEY", "GOOGLE_CSE_CX") if k in os.environ}
        try:
            rec = search_google_cse("test", 10, resolve_egress(), "TruthLens/0.1", None)
            self.assertEqual(rec["status"], "skipped")
            self.assertIn("GOOGLE_CSE_KEY", rec["reason"])
            self.assertEqual(rec["results"], [])
        finally:
            os.environ.update(env)


class SearxngSplitTests(unittest.TestCase):
    def test_parse_unresponsive_pairs_and_mojeek_skipped(self):
        from engines import _parse_unresponsive, search_searxng_engine, SEARXNG_CAPTCHA_SKIP
        self.assertEqual(_parse_unresponsive([["google", "access denied"], ["brave", "too many requests"]]),
                         {"google": "access denied", "brave": "too many requests"})
        self.assertEqual(_parse_unresponsive({"qwant": "CAPTCHA"}), {"qwant": "CAPTCHA"})
        rec = search_searxng_engine("q", 10, {"mode": "direct"}, "TruthLens/0.1", None, "mojeek")
        self.assertEqual(rec["status"], "skipped")
        self.assertIn("Altcha", rec["reason"])
        self.assertIn("mojeek", SEARXNG_CAPTCHA_SKIP)


class FanOutListTests(unittest.TestCase):
    def test_fan_out_flattens_list_records(self):
        import engines as E
        original = dict(E.ADAPTERS)
        def fake(query, count, egress, ua, profile=None):
            return [
                {"engine": "searxng_bing", "status": "ok", "results": [{"rank": 1, "url": "https://a.example/", "title": "A", "snippet": "", "is_ad": False}]},
                {"engine": "searxng_qwant", "status": "blocked", "results": [], "reason": "access denied"},
            ]
        try:
            E.ADAPTERS.clear()
            E.ADAPTERS["searxng"] = fake
            payload = E.fan_out("q", 10, engines=["searxng"])
            names = [r["engine"] for r in payload["engines"]]
            self.assertEqual(names, ["searxng_bing", "searxng_qwant"])
        finally:
            E.ADAPTERS.clear()
            E.ADAPTERS.update(original)


if __name__ == "__main__":
    unittest.main()
