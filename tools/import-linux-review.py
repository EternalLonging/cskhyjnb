"""Convert the Linux review DOCX into the built-in question bank."""

import argparse
from collections import Counter
import json
from pathlib import Path
import re
from xml.etree import ElementTree as ET
from zipfile import ZipFile


W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"
COURSE = "Linux 操作系统"
SOURCE = "Linux 操作系统复习 2026 计算机 v2"
OPTION = re.compile(r"([A-D])[.．、]\s*(.+)", re.S)
INLINE_KEY = re.compile(r"(?<=[。.)）])\s*([a-dA-D])$")
ANSWER = re.compile(r"^(?:【答案】|答案[：:])\s*")
CODE_TICK = chr(96)


def paragraph_text(paragraph):
    controls = {f"{W}tab": "\t", f"{W}br": "\n", f"{W}cr": "\n"}
    return "".join(
        node.text or "" if node.tag == f"{W}t" else controls.get(node.tag, "")
        for node in paragraph.iter()
    ).strip()


def inline_code(value):
    return CODE_TICK + value + CODE_TICK


def code_block(value):
    fence = CODE_TICK * 3
    return f"{fence}\n{value}\n{fence}"


def question(kind, number, topic, subtopic, stem, answer="", reference="", options=None):
    return {
        "id": f"linux-review-2026-{kind}-{number:03d}",
        "course": COURSE,
        "topic": topic,
        "subtopic": subtopic,
        "source": SOURCE,
        "source_stem": SOURCE,
        "number": number,
        "type": "single" if options else "short",
        "text": stem,
        "answer": answer,
        **({"options": options} if options else {}),
        **({"reference": reference} if reference else {}),
    }


def read_choices(table, first_number):
    lines = [text for p in table.iter(f"{W}p") if (text := paragraph_text(p))]
    while lines:
        option_start = next(i for i, line in enumerate(lines) if line.startswith("A."))
        stem, snippet = lines[0], lines[1:option_start]
        options = [OPTION.fullmatch(line) for line in lines[option_start:option_start + 4]]
        if len(options) != 4 or any(opt is None for opt in options):
            raise ValueError(f"Unexpected options for {stem!r}")
        if [opt[1] for opt in options] != list("ABCD"):
            raise ValueError(f"Unexpected option order for {stem!r}")
        lines = lines[option_start + 4:]
        notes = []
        while lines and lines[0].startswith("【"):
            notes.append(lines.pop(0))
        inline_key = INLINE_KEY.search(stem)
        if inline_key:
            answer = inline_key[1].upper()
            stem = stem[:inline_key.start()].rstrip()
        else:
            explicit_key = re.match(r"【答案】\s*([A-D])[.．、]", notes[0] if notes else "")
            if not explicit_key:
                raise ValueError(f"Missing answer for {stem!r}")
            answer = explicit_key[1]

        # Normalize source slips where the intended keyed option is clear.
        replacements = {}
        if "所有者用户增加可读权限" in stem:
            replacements["C"] = "chmod u+r file"
        if "文件名主体只有一个字符" in stem or "只找第一个字符任意" in stem:
            answer = "B"
        if "大于2M" in stem:
            replacements["C"] = "find /tmp -size +2M"
        if snippet:
            shell = "\n".join(snippet).translate(str.maketrans({"“": '"', "”": '"'}))
            shell = shell.replace("[ $a -eq $b]", '[ "$a" -eq "$b" ]')
            stem += "\n\n" + code_block(shell)

        option_texts = [replacements.get(opt[1], opt[2]) for opt in options]
        correct_text = option_texts[ord(answer) - ord("A")]
        # Identical alternatives should appear once, with the answer remapped.
        option_texts = list(dict.fromkeys(option_texts))
        answer = "ABCD"[option_texts.index(correct_text)]
        options = [
            {"label": label, "text": inline_code(value) if any(c in value for c in "*$\\") else value}
            for label, value in zip("ABCD", option_texts)
        ]
        yield question("choice", first_number, "选择题", "Linux 基础与应用", stem, answer,
                       "\n".join(notes), options)
        first_number += 1


def text_groups(paragraphs):
    group = []
    for text in [*paragraphs, ""]:
        if text:
            group.append(text)
        elif group:
            yield group
            group = []


def read_short_answers(lines):
    groups = list(text_groups(lines))
    commands = groups[0:9]
    remaining = [line for group in groups[9:] for line in group]
    first_regex = next(i for i, line in enumerate(remaining) if line.startswith("写出以下两个正则表达式"))
    first_concept = remaining.index("Linux稳定版和开发版的区别是什么？并分析版本号2.6.12每个数字代表的含义。")
    explanations = remaining[:first_regex]
    regexes = remaining[first_regex:first_concept]
    concepts = remaining[first_concept:]
    if [len(explanations), len(regexes), len(concepts)] != [30, 30, 69]:
        raise ValueError("Unexpected short-answer section structure")

    entries = []
    for stem, *answer in commands:
        if r"\work\deldir" in stem:
            stem = stem.replace(r"\work\deldir", "./work/deldir")
            answer = [line.removeprefix("Sudo ").replace("/work/deldir", "./work/deldir") for line in answer]
        entries.append(("Linux 命令实操", stem, code_block("\n".join(answer))))
    for offset in range(0, len(explanations), 3):
        stem, answer, location = explanations[offset:offset + 3]
        answer = ANSWER.sub("", answer)
        entries.append(("GCC 与进程信号", stem, "\n".join(re.split(r" {4,}", answer) + [location])))
    for offset in range(0, len(regexes), 3):
        stem, *answers = regexes[offset:offset + 3]
        stem = re.sub(r"(\([12]\))\s*(.*?)(?=\s*\(2\)|。?$)",
                      lambda m: m[1] + " " + inline_code(m[2]), stem)
        answers = [re.sub(r"^(\([12]\))(.*?)：", lambda m: m[1] + " " + inline_code(m[2]) + "：", line)
                   for line in answers]
        entries.append(("正则表达式", stem, "\n".join(answers)))
    for offset in range(0, len(concepts), 3):
        stem, answer, location = concepts[offset:offset + 3]
        entries.append(("Linux 原理与工具", stem, ANSWER.sub("", answer) + "\n" + location))
    return [
        question("short", number, "简答题", subtopic, stem, reference=reference)
        for number, (subtopic, stem, reference) in enumerate(entries, 1)
    ]


def read_program_questions(lines):
    lines = [line for line in lines if line]
    starts = [i for i, line in enumerate(lines) if re.match(r"^(?:[23]\.)?已知当前目录下有", line)]
    cmake_start = lines.index("(2)")
    if len(starts) != 3:
        raise ValueError("Expected three Makefile exercises")
    questions = []
    for number, (start, end) in enumerate(zip(starts, [*starts[1:], cmake_start]), 1):
        stem, intro, location, heading_one, code_one, heading_two, code_two, summary = lines[start:end]
        stem = re.sub(r"^[23]\.", "", stem)
        stem += "\n请分别用两种方式编写 Makefile，一种不使用自动变量，另一种使用自动变量并尽可能简化。"
        reference = "\n".join([
            ANSWER.sub("", intro), location, heading_one, code_block(code_one),
            heading_two, code_block(code_two), summary,
        ])
        questions.append(question("program", number, "程序分析设计", "Makefile", stem, reference=reference))

    demo_lines = lines[cmake_start + 4:]
    demos = [i for i, line in enumerate(demo_lines) if re.match(r"^demo[1-7]\s", line)]
    if len(demos) != 7:
        raise ValueError("Expected seven CMake examples")
    prompt = ["逐句分析下列 CMakeLists.txt 和构建命令，说明它们的功能。"]
    reference = []
    for start, end in zip(demos, [*demos[1:], len(demo_lines)]):
        heading, location, *examples = demo_lines[start:end]
        pairs = [line.split("\n", 1) for line in examples]
        commands = [command for command, _ in pairs]
        if heading.startswith("demo2 "):
            commands = ["CMakeLists.txt 沿用 demo1；在终端执行：", *commands[1:]]
        prompt += [heading, code_block("\n".join(commands))]
        reference += [heading, location]
        reference += [inline_code(command) + "\n" + explanation for command, explanation in pairs]
    questions.append(question("program", 4, "程序分析设计", "CMake",
                              "\n\n".join(prompt), reference="\n\n".join(reference)))
    return questions


def build_bank(source):
    with ZipFile(source) as archive:
        body = ET.fromstring(archive.read("word/document.xml")).find(f"{W}body")
    entries = []
    selected = "choice"
    sections = {"short": [], "program": []}
    for element in body:
        if element.tag == f"{W}tbl" and selected == "choice":
            entries.extend(read_choices(element, len(entries) + 1))
        elif element.tag == f"{W}p":
            text = paragraph_text(element)
            if text.startswith("二 简答题"):
                selected = "short"
            elif text.startswith("三 程序分析设计"):
                selected = "program"
            elif selected in sections:
                sections[selected].append(text)
    entries.extend(read_short_answers(sections["short"]))
    entries.extend(read_program_questions(sections["program"]))
    counts = Counter((q["topic"] for q in entries))
    if counts != {"选择题": 138, "简答题": 52, "程序分析设计": 4}:
        raise ValueError(f"Unexpected question counts: {counts}")
    return entries


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).resolve().parents[1] / "questions_linux_review.js")
    args = parser.parse_args()
    questions = build_bank(args.source)
    content = json.dumps(questions, ensure_ascii=False, indent=2)
    args.output.write_text(
        "// Generated by tools/import-linux-review.py.\n"
        "window.QUESTION_BANK = window.QUESTION_BANK || [];\n"
        f"window.QUESTION_BANK.push(...{content});\n",
        encoding="utf-8",
        newline="\n",
    )
    print(f"Imported {len(questions)} questions")


if __name__ == "__main__":
    main()
