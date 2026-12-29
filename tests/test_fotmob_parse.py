"""Regressions from the Nov-Dec 2026 outage: FotMob's data tag gained attributes, and the
ledger mixes LF and CRLF rows."""

import gzip
import json

import pandas as pd

from pitchvision.ingest.fotmob import page_props


def _page(tmp_path, tag: str):
    body = json.dumps({"props": {"pageProps": {"fixtures": {"allMatches": [{"id": 1}]}}}})
    p = tmp_path / "page.html.gz"
    with gzip.open(p, "wt", encoding="utf-8") as f:
        f.write(f"<html><body>{tag}{body}</script></body></html>")
    return p


def test_page_props_with_and_without_extra_attributes(tmp_path):
    base = '<script id="__NEXT_DATA__" type="application/json"'
    for extra in ("", ' crossorigin="anonymous"'):
        page = _page(tmp_path, f"{base}{extra}>")
        assert page_props(page)["fixtures"]["allMatches"] == [{"id": 1}]


def test_ledger_with_mixed_line_endings_reads_every_row(tmp_path):
    p = tmp_path / "ledger.csv"
    p.write_bytes(b"logged_at,fm_match_id\n2026-11-16T06:01:12,1\n2026-11-22T14:21:12,2\r\n")
    d = pd.read_csv(p, dtype=str, keep_default_na=False)
    assert list(d.fm_match_id) == ["1", "2"]
