"""Check whether the exact article answers the questions used to commission it."""
import re

# Count list promises in the three supported markets. The independent reader
# must still assess unrecognized phrasing, quality and semantic equivalence.
COUNT_TITLE = re.compile(
    r"^(?:top\s+([1-9]\d{0,2})(?=\s)|"
    r"(?:(?:the|os|as|las|los)\s+)?([1-9]\d{0,2})\s+"
    r"(?:best|top|free|ways|tips|steps|tools|alternatives|models|checks|examples|"
    r"mejor(?:es)?|melhor(?:es)?|formas|pasos|passos|modelos|herramientas|"
    r"ferramentas|alternativas|ejemplos|exemplos|consejos|dicas)\b)", re.I)
COUNT_STEPS = re.compile(r"\b(?:in|en|em)\s+([1-9]\d{0,2})\s+(?:steps|pasos|passos)\b", re.I)
FENCE = re.compile(r"^ {0,3}(\x60{3,}|~{3,})(.*)$")
METADATA = re.compile(r"^\s*(?:canonical_url|meta_title|meta_description)\s*:", re.I)

def text(value):
    return isinstance(value, str) and bool(value.strip())

def reader_lines(body, need):
    # A code example, comment, heading or image alt cannot fulfil a body promise.
    # A closing fence may be longer than its opener.
    fence = ""
    comment = False
    for line in body.splitlines():
        if fence:
            match = FENCE.match(line)
            if match and match[1].startswith(fence) and not match[2].strip():
                fence = ""
            continue
        if not comment:
            match = FENCE.match(line)
            if match:
                fence = match[1]
                continue
        visible = []
        while line:
            if comment:
                _, found, line = line.partition("-->")
                comment = not found
            else:
                prefix, found, line = line.partition("<!--")
                visible.append(prefix)
                comment = bool(found)
        value = "".join(visible)
        if not value.strip() or value.startswith(("    ", "\t")):
            continue
        need(not METADATA.match(value), "editor-fields")
        if not value.lstrip().startswith(("#", "![", "<")):
            yield value.strip()
    need(not fence and not comment, "wrong-format")

def validate_reader_answers(doc, markdown, need):
    """Fail closed on missing evidence. A passing structural check is not a review."""
    title, _, body = markdown.lstrip().partition("\n")
    title = title.removeprefix("# ").strip()
    evidence = doc.get("readerAnswers")
    if not isinstance(evidence, dict):
        evidence = {}
    need(bool(title) and evidence.get("title") == title and text(evidence.get("searchNeed")), "title-contract")
    lines = list(reader_lines(body, need))

    def supported(row, field):
        return (isinstance(row, dict) and text(row.get(field)) and text(row.get("answer")) and
                any(row["answer"].strip() in line for line in lines))

    def checked_rows(name, field, problem):
        rows = evidence.get(name)
        if not isinstance(rows, list) or not rows or not all(supported(row, field) for row in rows):
            need(False, problem)
            return []
        for key in (field, "answer"):
            need(len({" ".join(row[key].casefold().split()) for row in rows}) == len(rows), problem)
        return rows

    checked_rows("promises", "promise", "title-contract")
    checked_rows("questions", "question", "buyer-gap")
    count = COUNT_TITLE.match(title) or COUNT_STEPS.search(title)
    if count or "listCount" in evidence or "items" in evidence:
        expected = int(next(x for x in count.groups() if x)) if count else evidence.get("listCount")
        declared = evidence.get("listCount", expected)
        items = checked_rows("items", "label", "title-contract")
        need(type(expected) is int and type(declared) is int and expected > 0
             and len(items) == expected == declared, "title-contract")
    value = evidence.get("contribution")
    facts = doc.get("facts") or []
    ok = (isinstance(facts, list) and supported(value, "decision") and value.get("kind") in
          ("calculation", "measured", "worked-example", "source-comparison", "procedure") and
          isinstance(value.get("factIndexes"), list) and bool(value["factIndexes"]))
    if ok:
        ids = value["factIndexes"]
        ok = (all(type(i) is int and 0 <= i < len(facts) and isinstance(facts[i], dict)
                  and facts[i].get("verified") is True for i in ids) and len(set(ids)) == len(ids))
        if ok and value["kind"] in {"calculation", "measured"}:
            ok = any(facts[i].get("basis") == value["kind"] for i in ids)
        if ok and value["kind"] == "source-comparison":
            ok = len({facts[i]["source"] for i in ids if text(facts[i].get("source"))}) >= 2
    need(ok, "no-new-evidence")
