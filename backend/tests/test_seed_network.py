# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""Demo network seed — site names, unit codes, and the asset codes the brief links to."""
import re
from pathlib import Path

import seed_network as sn

FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "src"


def _codes():
    """Every asset code the seed builds, without touching a database."""
    out = set()
    for line, depot, _y, _p, sector in sn.LINES:
        for stn in sn.STATIONS[line]:
            is_hub = stn == sn.STATIONS[line][-1]
            for _c, pfx, *_r, per, _cy, _mk in ((c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7])
                                                for c in sn.CLASSES[sector]):
                for k in range(per[1] if is_hub else per[0]):
                    out.add(f"{depot}-{sn._abbr(stn)}-{pfx}-{k + 1:02d}")
    return out


def test_demo_sites():
    assert [(l[0], l[1]) for l in sn.LINES] == [
        ("Central Works & Depot", "CWD"),
        ("Eastern Grid 132 kV Substation", "EGS"),
        ("City Water Treatment Plant", "CWT"),
        ("Bengal Steel & Rolling Mill", "BSR"),
    ]
    assert set(sn.STATIONS) == {l[0] for l in sn.LINES}


def test_no_old_site_names_or_codes():
    old = re.compile(r"Riverside|Hillcrest|Lakeside|Foundry|\b(RVM|HCS|LWW|FLF)-")
    src = Path(sn.__file__).read_text()
    for f in ("ask.jsx", "App.jsx", "aihub.jsx"):
        src += (FRONTEND / f).read_text()
    assert not old.search(src)


def test_public_demo_carries_no_transit_identity():
    """amps-demo is a neutral estate: no station, metro or railway wording in the seed."""
    bad = re.compile(r"(?i)metro|railway|third rail|traction|hscb|civic centre|tunnel|viaduct|\bMTD\b")
    src = Path(sn.__file__).read_text() + (Path(sn.__file__).parent / "app" / "checksheet_seed.py").read_text()
    for f in ("aihub.jsx", "checksheets.js"):
        src += (FRONTEND / f).read_text()
    assert not bad.search(re.sub(r"(?m)^\s*(#|//).*$", "", src))


def test_demo_snap_links_resolve_to_seeded_codes():
    linked = set()
    for f in ("App.jsx", "aihub.jsx"):
        linked |= set(re.findall(r"SNAP_DEMO = '([A-Z0-9-]+)'", (FRONTEND / f).read_text()))
    assert linked == {"CWD-CEN-DCB-01"}
    assert linked <= _codes()


def test_demo_letters_are_synthetic_and_cite_their_thread():
    codes = _codes()
    refs = {r[4] for r in sn.LETTERS}
    units = {l[1] for l in sn.LINES}
    for unit, seq, _ago, mode, ref, subj, assets, brief, frm, to, _cc in sn.LETTERS:
        assert unit in units and mode in ("letter", "email", "mom")
        assert {a.strip() for a in assets.split(",")} <= codes, ref
        for cited in re.findall(r"\b(?:DI|HFC|VOL|IBS)/[A-Z0-9/]+\d", brief):
            assert cited in refs, f"{ref} cites unknown {cited}"
        assert not re.search(r"Metro|KMRCL|Kolkata|Green Line", subj + brief + frm + to)
    keys = [(r[0], "mom" if r[3] == "mom" else "corr", r[1]) for r in sn.LETTERS]
    assert len(keys) == len(set(keys))   # (line, register, SL) is unique in the table


def test_drawings_demo_patterns_match_seeded_codes():
    import fnmatch
    import json
    reg = json.loads((Path(sn.__file__).parent / "app" / "demo" / "drawings_demo.json").read_text())
    codes = _codes()
    for d in reg["drawings"]:
        assert any(fnmatch.filter(codes, p) for p in d["match"]), d["id"]
