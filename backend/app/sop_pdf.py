# SPDX-License-Identifier: MIT
# Copyright (c) 2026 Arup Biswas
# AMPS - Asset & Preventive Maintenance System (https://github.com/arupbiswas1994-byte/amps)

"""The SOP as a real A4 PDF — stdlib only (the image ships no PDF library).

A tiny PDF writer: the two standard fonts every reader has (Helvetica and
Helvetica-Bold, WinAnsi), their AFM widths for word-wrap, Flate-compressed
page streams. Lays out the same sheet as the HTML print view: header block,
purpose/scope, a red safety box, tools, references, the numbered steps table
(Done / Initials columns, header repeated on each page), records, linked
checksheets, sign-off, page footers, and a DRAFT watermark when unapproved."""
import zlib

# AFM advance widths (1/1000 em) for chars 32..126
_W = {
    "F1": [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
           556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
           500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469,
           556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
           278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
    "F2": [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556,
           556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278,
           556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584,
           556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556,
           333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
}
_EXTRA = {"F1": {"—": 1000, "–": 556, "“": 333, "”": 333, "‘": 222, "’": 222, "•": 350, "…": 1000, "°": 400,
                 "·": 278, "×": 584, "é": 556},
          "F2": {"—": 1000, "–": 556, "“": 500, "”": 500, "‘": 278, "’": 278, "•": 350, "…": 1000, "°": 400,
                 "·": 278, "×": 584, "é": 556}}
_SUB = {"✓": "v", "→": "->", "←": "<-", "≤": "<=", "≥": ">=", "±": "+/-", "₹": "Rs ", " ": " ", "−": "-",
        "\t": " ", "\r": ""}

A4 = (595.28, 841.89)
M = 40            # page margin
INK = (0.08, 0.09, 0.11)
MUT = (0.36, 0.38, 0.44)
RED = (0.71, 0.14, 0.10)
NOTE = (0.54, 0.29, 0.0)
GRID = (0.60, 0.63, 0.68)


def _norm(s) -> str:
    s = str(s if s is not None else "")
    for a, b in _SUB.items():
        s = s.replace(a, b)
    return s


def width(s: str, font: str, size: float) -> float:
    w, ex = _W[font], _EXTRA[font]
    t = 0
    for ch in _norm(s):
        o = ord(ch)
        t += w[o - 32] if 32 <= o <= 126 else ex.get(ch, 556)
    return t * size / 1000


def wrap(s: str, font: str, size: float, maxw: float) -> list[str]:
    out = []
    for para in _norm(s).split("\n"):
        line = ""
        for word in para.split(" "):
            cand = f"{line} {word}" if line else word
            if width(cand, font, size) <= maxw:
                line = cand
                continue
            if line:
                out.append(line)
            while width(word, font, size) > maxw:   # a single over-long token: hard split
                k = len(word)
                while k > 1 and width(word[:k], font, size) > maxw:
                    k -= 1
                out.append(word[:k]); word = word[k:]
            line = word
        out.append(line)
    return out


def _lit(s: str) -> str:
    b = _norm(s).encode("cp1252", errors="replace")
    return "(" + b.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)").decode("latin-1") + ")"


class _Doc:
    def __init__(self):
        self.pages: list[list[str]] = []
        self.y = 0.0
        self.on_new_page = None
        self.new_page()

    # -- drawing primitives (y measured from the top) --
    @property
    def ops(self):
        return self.pages[-1]

    def new_page(self):
        self.pages.append([])
        self.y = M
        if self.on_new_page:
            self.on_new_page(self)

    def text(self, x, y, s, font="F1", size=10, color=INK):
        self.ops.append(f"BT {color[0]:.3f} {color[1]:.3f} {color[2]:.3f} rg /{font} {size} Tf "
                        f"{x:.2f} {A4[1] - y:.2f} Td {_lit(s)} Tj ET")

    def rect(self, x, y, w, h, stroke=GRID, fill=None, lw=0.6):
        op = []
        if fill:
            op.append(f"{fill[0]:.3f} {fill[1]:.3f} {fill[2]:.3f} rg")
        if stroke:
            op.append(f"{stroke[0]:.3f} {stroke[1]:.3f} {stroke[2]:.3f} RG {lw} w")
        op.append(f"{x:.2f} {A4[1] - y - h:.2f} {w:.2f} {h:.2f} re {'B' if fill and stroke else 'f' if fill else 'S'}")
        self.ops.append(" ".join(op))

    def ensure(self, h):
        if self.y + h > A4[1] - M - 18:
            self.new_page()

    # -- flow helpers --
    def para(self, s, font="F1", size=10, color=INK, x=M, w=None, lead=1.35, gap=4):
        w = w or A4[0] - 2 * M
        for ln in wrap(s, font, size, w):
            self.ensure(size * lead)
            self.text(x, self.y + size, ln, font, size, color)
            self.y += size * lead
        self.y += gap

    def heading(self, s, color=(0.16, 0.20, 0.25)):
        self.ensure(30)
        self.y += 8
        self.text(M, self.y + 9, s.upper(), "F2", 9, color)
        self.y += 15

    def bullets(self, xs, size=9.5, x=M, w=None, color=INK):
        w = w or A4[0] - 2 * M
        for item in xs or ["—"]:
            lines = wrap(str(item), "F1", size, w - 12)
            for i, ln in enumerate(lines):
                self.ensure(size * 1.35)
                if i == 0:
                    self.text(x + 2, self.y + size, "•", "F1", size, color)
                self.text(x + 12, self.y + size, ln, "F1", size, color)
                self.y += size * 1.35
        self.y += 3


def render_pdf(d: dict, org: str = "") -> bytes:
    """d = the SOP as sops._out(full=True) returns it."""
    draft = d.get("status") != "published"
    doc = _Doc()
    W = A4[0] - 2 * M
    v = lambda x: str(x) if x not in (None, "") else "—"  # noqa: E731

    # header
    doc.text(M, doc.y + 8, ((org + " · ") if org else "") + "STANDARD OPERATING PROCEDURE", "F1", 8, MUT)
    doc.y += 14
    doc.para(d.get("title") or "SOP", "F2", 15, gap=2)
    if draft:
        doc.text(M, doc.y + 9, "DRAFT · pending in-charge approval — not for use on the floor until approved",
                 "F2", 9, RED)
        doc.y += 15
    cells = [[("SOP no.", d.get("number")), ("Version", f"v{d.get('version')}"),
              ("Effective", d.get("effective_date")), ("Approved by", d.get("approved_by"))],
             [("System", d.get("system")), ("Asset class", d.get("asset_class")), ("Task", d.get("task"))]]
    for row in cells:
        cw = [W / 4] * 4 if len(row) == 4 else [W / 4, W / 4, W / 2]
        hts = [12 + 11.5 * len(wrap(v(val), "F1", 9.5, c - 8)) for (_, val), c in zip(row, cw)]
        h = max(hts) + 4
        doc.ensure(h)
        x = M
        for (lab, val), c in zip(row, cw):
            doc.rect(x, doc.y, c, h)
            doc.text(x + 4, doc.y + 9, lab.upper(), "F2", 6.5, MUT)
            yy = doc.y + 20
            for ln in wrap(v(val), "F1", 9.5, c - 8):
                doc.text(x + 4, yy, ln, "F1", 9.5); yy += 11.5
            x += c
        doc.y += h
    doc.y += 4

    # purpose / scope
    paras = [p.strip() for p in (d.get("purpose") or "").split("\n\n") if p.strip()]
    purpose = [p for p in paras if not p.lower().startswith("scope:")]
    scope = [p.split(":", 1)[1].strip() for p in paras if p.lower().startswith("scope:")]
    if purpose:
        doc.heading("Purpose")
        for p in purpose:
            doc.para(p, size=9.5)
    if scope:
        doc.heading("Scope")
        for p in scope:
            doc.para(p, size=9.5)

    # safety box: measure, then draw border + content
    safety = d.get("safety") or ["—"]
    lines = sum(len(wrap(s, "F1", 9.5, W - 32)) for s in safety)
    h = 26 + lines * 9.5 * 1.35 + 6
    if h < A4[1] - 2 * M - 40:
        doc.ensure(h + 10)
    doc.y += 8
    top = doc.y
    if top + h <= A4[1] - M - 18:
        doc.rect(M, top, W, h, stroke=RED, fill=(1, 0.965, 0.96), lw=1.4)
    doc.text(M + 10, doc.y + 15, "SAFETY & PPE", "F2", 9, RED)
    doc.y += 22
    doc.bullets(safety, x=M + 10, w=W - 20)
    doc.y = max(doc.y, top + h)

    doc.heading("Tools & materials")
    doc.bullets(d.get("tools"))
    doc.heading("References")
    doc.bullets([f"{(r.get('kind') or '').title()}: {r.get('label') or r.get('id') or ''}" for r in d.get("refs") or []])

    # procedure table
    cols = [(24, "#"), (W - 24 - 44 - 56, "Step"), (44, "Done"), (56, "Initials")]

    def thead(dd):
        dd.rect(M, dd.y, W, 16, fill=(0.945, 0.953, 0.965))
        x = M
        for c, lab in cols:
            dd.rect(x, dd.y, c, 16)
            dd.text(x + 4, dd.y + 11, lab, "F2", 8.5, (0.16, 0.20, 0.25))
            x += c
        dd.y += 16

    doc.heading("Procedure")
    doc.ensure(40)
    thead(doc)
    steps = d.get("steps") or []
    for i, st in enumerate(steps, 1):
        tl = wrap(st.get("text", ""), "F1", 9.5, cols[1][0] - 8)
        nl = wrap(st["note"], "F1", 8.5, cols[1][0] - 8) if st.get("note") else []
        h = 8 + len(tl) * 12 + len(nl) * 10.5
        if doc.y + h > A4[1] - M - 18:
            doc.new_page(); thead(doc)
        x = M
        for c, _ in cols:
            doc.rect(x, doc.y, c, h)
            x += c
        doc.text(M + 4, doc.y + 13, str(i), "F2", 9.5)
        doc.rect(M + cols[0][0] + cols[1][0] + 15, doc.y + 5, 12, 12, stroke=MUT)   # tick box
        yy = doc.y + 13
        for ln in tl:
            doc.text(M + 28, yy, ln, "F1", 9.5); yy += 12
        for ln in nl:
            doc.text(M + 28, yy - 1, ln, "F1", 8.5, NOTE); yy += 10.5
        doc.y += h
    if not steps:
        doc.para("No steps yet.", color=MUT)

    cs = d.get("checksheets") or []
    doc.heading("Records")
    doc.bullets([f"Checksheet “{c['label']}” v{c.get('version') or 1} — filled and signed for each job" for c in cs]
                or ["The checksheet for this task — filled and signed for each job"])
    doc.bullets(["Permit-to-work / possession record", "Defect (fault log / job card) for every Not OK item"])

    doc.heading("Sign-off")
    doc.ensure(40)
    x = M
    for lab in ("Carried out by (name, sign)", "Supervised by", "Date / time"):
        doc.rect(x, doc.y, W / 3, 34)
        doc.text(x + 4, doc.y + 30, lab, "F1", 8, MUT)
        x += W / 3
    doc.y += 40

    # footers + watermark, now that the page count is known
    n = len(doc.pages)
    foot = f"{v(d.get('number'))} v{d.get('version')} · printed from AMPS · a printed copy is uncontrolled: check the version before use"
    for k, ops in enumerate(doc.pages, 1):
        ops.append(f"BT {MUT[0]} {MUT[1]} {MUT[2]} rg /F1 7.5 Tf {M} {M - 14} Td {_lit(foot)} Tj ET")
        pg = f"page {k} of {n}"
        ops.append(f"BT {MUT[0]} {MUT[1]} {MUT[2]} rg /F1 7.5 Tf {A4[0] - M - width(pg, 'F1', 7.5):.2f} {M - 14} Td "
                   f"{_lit(pg)} Tj ET")
        if draft:   # behind everything: prepend
            ops.insert(0, "q BT 1 0.90 0.89 rg /F2 110 Tf 0.819 0.574 -0.574 0.819 150 210 Tm (DRAFT) Tj ET Q")
    return _assemble(doc.pages, d.get("title") or "SOP")


def _assemble(pages: list[list[str]], title: str) -> bytes:
    objs: list[bytes] = []

    def add(b: bytes) -> int:
        objs.append(b); return len(objs)

    add(b"")   # 1 catalog (filled below)
    add(b"")   # 2 pages
    f1 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    f2 = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")
    kids = []
    for ops in pages:
        raw = zlib.compress("\n".join(ops).encode("latin-1"))
        c = add(b"<< /Length %d /Filter /FlateDecode >>\nstream\n" % len(raw) + raw + b"\nendstream")
        kids.append(add(("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %.2f %.2f] /Contents %d 0 R "
                         "/Resources << /Font << /F1 %d 0 R /F2 %d 0 R >> >> >>" % (A4[0], A4[1], c, f1, f2)).encode()))
    objs[0] = b"<< /Type /Catalog /Pages 2 0 R >>"
    objs[1] = ("<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join(f"{k} 0 R" for k in kids), len(kids))).encode()
    utf16 = ("\ufeff" + title).encode("utf-16-be").hex().upper().encode()   # PDF text string, any script
    info = add(b"<< /Title <" + utf16 + b"> /Producer (AMPS) >>")
    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offs = []
    for i, b in enumerate(objs, 1):
        offs.append(len(out))
        out += b"%d 0 obj\n" % i + b + b"\nendobj\n"
    xref = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(objs) + 1)
    out += b"".join(b"%010d 00000 n \n" % o for o in offs)
    out += b"trailer\n<< /Size %d /Root 1 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (len(objs) + 1, info, xref)
    return bytes(out)
