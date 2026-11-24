"""Parse a Google-style advanced query into a structured filter plus a plain-text core.

Credit: Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.

The filter is a conjunction of *groups*; each group is a disjunction of
clauses (``A OR B``). AND is implicit (Google treats a literal ``AND`` as a
no-op word; we drop it and note that). Lowercase ``or`` is a plain word on
Google, so we keep it as a term and record a warning — that is faithful to the
engine, not a guess about intent.

Supported: site: -site: inurl: allinurl: intitle: allintitle: intext:
allintext: inbody: (alias of intext) filetype: ext: before: after: "exact"
-term -"phrase" OR | AROUND(n) related: cache:
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from typing import Optional

# Operators that take a value.
VALUE_OPS = {
    "site", "inurl", "intitle", "intext", "inbody", "filetype", "ext",
    "before", "after", "related", "cache", "allintext", "allintitle", "allinurl",
}
ALIASES = {"ext": "filetype", "inbody": "intext"}
ALLIN = {"allintext": "intext", "allintitle": "intitle", "allinurl": "inurl"}

_TOKEN_RE = re.compile(
    r"""
    (?P<neg>-)?
    (?:
        (?P<op>[A-Za-z]+):(?P<opval>"[^"]*"?|[^\s()"]*)   # op:value or op:"value"
      | (?P<around>AROUND\((?P<n>\d+)\))
      | (?P<phrase>"[^"]*"?)
      | (?P<pipe>\|)
      | (?P<paren>[()])
      | (?P<word>[^\s()"|]+)
    )
    """,
    re.VERBOSE,
)


@dataclass
class Clause:
    op: str            # site | inurl | intitle | intext | filetype | before | after | phrase | term | around | related
    value: str
    negate: bool = False
    extra: dict = field(default_factory=dict)

    def key(self) -> str:
        sign = "-" if self.negate else ""
        if self.op == "around":
            return f"{sign}AROUND({self.extra.get('n')}):{self.extra.get('left')}~{self.extra.get('right')}"
        return f"{sign}{self.op}:{self.value}"


@dataclass
class ParsedQuery:
    raw: str
    core: str
    groups: list[list[Clause]]
    cache: Optional[str] = None
    allin: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    # Convenience views (positive, ungrouped single clauses only).
    def values(self, op: str, negate: bool = False) -> list[str]:
        out = []
        for g in self.groups:
            for c in g:
                if c.op == op and c.negate == negate:
                    out.append(c.value)
        return out

    def single(self, op: str, negate: bool = False) -> list[str]:
        """Values for op that stand alone in their group (not inside an OR)."""
        return [g[0].value for g in self.groups if len(g) == 1 and g[0].op == op and g[0].negate == negate]

    def operator_groups(self) -> list[list[Clause]]:
        """Groups that constrain results (plain positive terms are ranking hints, not filters)."""
        return [g for g in self.groups if not (len(g) == 1 and g[0].op == "term" and not g[0].negate)]

    def has_operators(self) -> bool:
        return bool(self.operator_groups()) or bool(self.cache)

    def to_dict(self) -> dict:
        d = asdict(self)
        d["operator_keys"] = [" OR ".join(c.key() for c in g) for g in self.operator_groups()]
        return d


def _unquote(v: str) -> str:
    v = v.strip()
    if v.startswith('"'):
        v = v[1:]
    if v.endswith('"'):
        v = v[:-1]
    return v.strip()


def parse(query: str) -> ParsedQuery:
    raw = " ".join((query or "").split())
    warnings: list[str] = []
    clauses: list[Clause] = []
    joins: list[bool] = []  # joins[i] True => clause i is OR-joined to clause i-1
    pending_or = False
    cache = None
    allin: dict = {}
    core_parts: list[str] = []
    last_clause_for_around: Optional[Clause] = None
    pending_around: Optional[int] = None

    def add(c: Clause) -> None:
        nonlocal pending_or, last_clause_for_around, pending_around
        if pending_around is not None and last_clause_for_around is not None and c.op in {"term", "phrase"} and not c.negate:
            left = last_clause_for_around
            # Replace the left clause with an AROUND clause.
            idx = len(clauses) - 1
            clauses[idx] = Clause("around", f"{left.value}~{c.value}", False, {"n": pending_around, "left": left.value, "right": c.value})
            pending_around = None
            last_clause_for_around = clauses[idx]
            return
        clauses.append(c)
        joins.append(pending_or and len(clauses) > 1)
        pending_or = False
        last_clause_for_around = c

    tokens = list(_TOKEN_RE.finditer(raw))
    i = 0
    while i < len(tokens):
        m = tokens[i]
        i += 1
        neg = bool(m.group("neg"))
        if m.group("paren"):
            continue
        if m.group("pipe"):
            pending_or = True
            continue
        if m.group("around"):
            pending_around = int(m.group("n"))
            continue
        if m.group("op") is not None:
            op = m.group("op").lower()
            val = _unquote(m.group("opval") or "")
            if op not in VALUE_OPS:
                # e.g. "http:" or "foo:bar": treat as a plain word, Google does similar.
                word = m.group(0).lstrip("-")
                add(Clause("term", word.lower(), neg))
                core_parts.append(word)
                continue
            if not val and op in ALLIN:
                val = ""  # "allintext: a b" — words follow after a space
            elif not val:
                warnings.append(f"empty operator value for {op}: (Google treats it as a word)")
                add(Clause("term", op, neg))
                core_parts.append(op)
                continue
            if op == "cache":
                cache = val
                continue
            if op in ALLIN:
                # allintext: consumes the rest of the plain words.
                words = [val] if val else []
                while i < len(tokens) and tokens[i].group("word") and not tokens[i].group("neg"):
                    words.append(tokens[i].group("word"))
                    i += 1
                allin[op] = words
                for w in words:
                    add(Clause(ALLIN[op], w.lower(), False))
                    core_parts.append(w)
                continue
            op = ALIASES.get(op, op)
            if op in {"before", "after"}:
                if not re.fullmatch(r"\d{4}(-\d{1,2}(-\d{1,2})?)?", val):
                    warnings.append(f"{op}: value {val!r} is not YYYY[-MM[-DD]]")
            if op == "filetype":
                val = val.lower().lstrip(".")
            if op == "site":
                val = val.lower().lstrip("*").strip("/")
            add(Clause(op, val if op in {"before", "after", "related"} else val.lower(), neg))
            if op in {"intext", "intitle"} and not neg:
                core_parts.append(f'"{val}"' if " " in val else val)
            continue
        if m.group("phrase") is not None:
            ph = _unquote(m.group("phrase"))
            if not ph:
                continue
            add(Clause("phrase", ph.lower(), neg))
            if not neg:
                core_parts.append(f'"{ph}"')
            continue
        word = m.group("word")
        if word is None:
            continue
        if word == "OR":
            pending_or = True
            continue
        if word == "AND":
            warnings.append("literal AND is ignored by Google (AND is implicit); dropped")
            continue
        if word.lower() == "or" and word != "OR":
            warnings.append("lowercase 'or' is a plain search word on Google, not the OR operator")
        if word.lower() in VALUE_OPS and not neg:
            warnings.append(f"bare word {word!r} looks like a broken operator (missing ':value'); kept as a word")
        add(Clause("term", word.lower(), neg))
        if not neg:
            core_parts.append(word)

    if pending_around is not None:
        warnings.append("AROUND(n) without a right-hand term; ignored")

    groups: list[list[Clause]] = []
    for c, j in zip(clauses, joins):
        if j and groups:
            groups[-1].append(c)
        else:
            groups.append([c])
    for g in groups:
        if len(g) > 1 and any(c.negate for c in g):
            warnings.append("negated clause inside OR group; scored as written")

    core = " ".join(core_parts)
    return ParsedQuery(raw=raw, core=core, groups=groups, cache=cache, allin=allin, warnings=sorted(set(warnings)))


def plain_core(parsed: ParsedQuery) -> str:
    """Core text without quotes — the 'plain twin' used by the canary detector."""
    return " ".join(parsed.core.replace('"', " ").split())
