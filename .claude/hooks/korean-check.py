"""Korean-only check for BIG TAVERN sessions.

stop: reads the transcript and blocks the stop when the assistant text written since the last
incoming message holds an English sentence, so the reply gets rewritten in Korean.
pretool: denies a Bash/Agent call whose `description` (shown to the user) is English.
"""
import json
import re
import sys

MIN_RUN = 6  # consecutive English words that count as an English sentence


def strip_code(text: str) -> str:
    text = re.sub(r"```.*?```", " ", text, flags=re.S)
    text = re.sub(r"`[^`]*`", " ", text)
    text = re.sub(r"https?://\S+", " ", text)
    text = re.sub(r"\S*[/\\]\S*", " ", text)
    return text


def english_runs(text: str) -> list[str]:
    found = []
    for line in strip_code(text).splitlines():
        run: list[str] = []
        for tok in re.split(r"[\s,;:()\[\]\"“”]+", line):
            word = tok.strip(".!?*_#>-—–'’")
            if word and re.fullmatch(r"[A-Za-z][A-Za-z'’-]*", word):
                run.append(word)
                continue
            if word:  # any non-English token ends the run
                if len(run) >= MIN_RUN:
                    found.append(" ".join(run))
                run = []
        if len(run) >= MIN_RUN:
            found.append(" ".join(run))
    return found


def is_incoming(entry: dict) -> bool:
    if entry.get("type") != "user":
        return False
    content = (entry.get("message") or {}).get("content")
    if isinstance(content, str):
        return True
    if isinstance(content, list):
        kinds = {c.get("type") for c in content if isinstance(c, dict)}
        return "tool_result" not in kinds and "text" in kinds
    return False


def stop(data: dict) -> None:
    if data.get("stop_hook_active"):
        return
    path = data.get("transcript_path")
    if not path:
        return
    try:
        lines = open(path, encoding="utf-8").read().splitlines()
    except OSError:
        return
    texts: list[str] = []
    for line in reversed(lines):
        try:
            entry = json.loads(line)
        except ValueError:
            continue
        if is_incoming(entry):
            break
        if entry.get("type") == "assistant":
            for c in (entry.get("message") or {}).get("content") or []:
                if isinstance(c, dict) and c.get("type") == "text":
                    texts.append(c.get("text", ""))
    runs = [r for t in texts for r in english_runs(t)]
    if runs:
        sample = " / ".join(runs[:3])[:300]
        print(json.dumps({
            "decision": "block",
            "reason": "사용자에게 보인 문장에 영어가 있다: \"" + sample + "\". 같은 내용을 한국어로 다시 써서 보내라(코드, 파일 경로, 식별자는 그대로).",
        }, ensure_ascii=False))


def pretool(data: dict) -> None:
    desc = (data.get("tool_input") or {}).get("description") or ""
    words = re.findall(r"[A-Za-z]{2,}", strip_code(desc))
    if desc and not re.search(r"[가-힣]", desc) and len(words) >= 3:
        print(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "PreToolUse",
                "permissionDecision": "deny",
                "permissionDecisionReason": "도구 설명(description)이 영어다. 한국어로 다시 써서 호출하라: " + desc[:120],
            }
        }, ensure_ascii=False))


if __name__ == "__main__":
    payload = json.load(sys.stdin)
    {"stop": stop, "pretool": pretool}[sys.argv[1]](payload)
