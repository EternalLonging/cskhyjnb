"""Import the CH1–CH9 matching exercises from an Excel workbook."""

import json
import posixpath
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
EXPECTED_ANSWERS = [
    ["Data", "utilities", "specialized", "midrange computers", "PDAs", "RAM", "optical disks", "USB", "Worksheet", "Web"],
    ["program", "software", "system software", "desktop", "system unit", "output", "solid-state", "modem", "presentation", "network"],
    ["ARPANET", "browsers", "Web pages", "computer", "spam", "profiles", "wiki", "currency", "cloud", "B2B"],
    ["communicating", "ISP", "e-mail", "instant messaging", "LinkedIn", "Web log", "microblog", "search services", "C2C", "Internet"],
    ["specialized", "ribbon", "spreadsheet", "styles", "image editor", "raster", "DBMS", "vector", "QR codes", "Software suite"],
    ["buttons", "galleries", "word processor", "spreadsheet", "database", "image editor", "map", "store", "cloud", "utility"],
    ["device drivers", "interface", "GUI", "tabs", "embedded", "Mountain Lion", "Linux", "WebOS", "file compression", "add a device"],
    ["utilities", "warm boot", "NOS", "platform", "Launchpad", "virtualization", "Android", "antivirus", "fragmented", "driver"],
    ["laptop", "handheld", "Unicode", "logical", "multicore"],
    ["DIMM", "expansion", "PCIe", "MIDI", "AC"],
    ["cache", "slots", "multicore", "smart cards", "random access"],
    ["flash", "power supply unit", "system", "USB", "Plug and Play"],
    ["toggle key", "mechanical", "scanners", "UPC", "stylus"],
    ["plotters", "MagicJack", "active-display area", "digital camera", "dot pitch"],
    ["touch", "scanner", "wireless", "OCR", "virtual"],
    ["WebCam", "cloud", "dpi", "VoIP", "resolution"],
    ["mass storage", "CD-RW", "cylinder", "writing", "reading"],
    ["storage devices", "file compression", "network attached storage", "tracks", "CD-R"],
    ["wireless modem", "client", "switch", "intranet", "4g"],
    ["peer-to-peer", "protocols", "microwave", "bus", "intrusion detection systems"],
    ["property", "electronic profiles", "computer monitoring software", "first-party", "Web bug"],
    ["virus", "Computer Fraud and Abuse Act", "biometric scanning", "VPN", "copyright"],
    ["accuracy", "information brokers", "cookies", "spyware", "malware"],
    ["zombies", "phishing", "biometric", "encryption", "plagiarism"],
]


def cell_text(cell, shared_strings):
    inline = cell.find("m:is", NS)
    value = cell.find("m:v", NS)
    text = (
        "".join(node.text or "" for node in inline.iterfind(".//m:t", NS))
        if inline is not None
        else (value.text if value is not None else "")
    )
    if cell.attrib.get("t") == "s" and text:
        text = shared_strings[int(text)]
    return " ".join(text.split())


def read_matching_groups(source):
    with zipfile.ZipFile(source) as archive:
        shared_strings = []
        if "xl/sharedStrings.xml" in archive.namelist():
            shared_root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
            shared_strings = [
                "".join(node.text or "" for node in item.iterfind(".//m:t", NS))
                for item in shared_root.findall("m:si", NS)
            ]
        workbook = ET.fromstring(archive.read("xl/workbook.xml"))
        relationships = ET.fromstring(archive.read("xl/_rels/workbook.xml.rels"))
        relationship_targets = {item.attrib["Id"]: item.attrib["Target"] for item in relationships}
        matching_sheet = next(
            sheet for sheet in workbook.find("m:sheets", NS)
            if sheet.attrib["name"] == "匹配题"
        )
        relationship_id = matching_sheet.attrib[
            "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
        ]
        sheet_path = posixpath.normpath(
            posixpath.join("xl", relationship_targets[relationship_id])
        )
        sheet = ET.fromstring(archive.read(sheet_path))

    groups = []
    active = None
    for row in sheet.findall(".//m:sheetData/m:row", NS):
        row_number = int(row.attrib["r"])
        values = {}
        for cell in row.findall("m:c", NS):
            column = "".join(character for character in cell.attrib["r"] if character.isalpha())
            value = cell_text(cell, shared_strings)
            if value:
                values[column] = value

        if row_number == 1:
            continue
        prompts = [values.get(chr(ord("B") + index), "") for index in range(10)]
        if any(prompts):
            active = {"source_row": row_number, "prompts": [prompt for prompt in prompts if prompt]}
            groups.append(active)
        elif active and values.get("A") and values["A"] != "###":
            active.setdefault("options", []).append(values["A"])
        elif values.get("A") == "###":
            active = None

    return groups


def build_questions(groups):
    if len(groups) != len(EXPECTED_ANSWERS):
        raise ValueError(f"Expected {len(EXPECTED_ANSWERS)} matching groups, found {len(groups)}")

    questions = []
    for group_number, (group, answers) in enumerate(zip(groups, EXPECTED_ANSWERS), 1):
        prompts = group["prompts"]
        options = group.get("options", [])
        if len(prompts) != len(answers) or len(options) != len(prompts):
            raise ValueError(
                f"Group {group_number} has {len(prompts)} prompts, "
                f"{len(options)} choices and {len(answers)} mapped answers"
            )
        if group_number == 12:
            options[options.index("slate")] = "power supply unit"
        if group_number == 5:
            # The answer list omits the required category term and includes an unrelated distractor.
            options.append("specialized")
        if group_number == 22:
            options[0] = "Computer Fraud and Abuse Act"
        options_by_normalized = {option.casefold(): option for option in options}
        answers = [options_by_normalized.get(answer.casefold(), answer) for answer in answers]
        if len(set(answers)) != len(answers) or any(answer not in options for answer in answers):
            missing = [answer for answer in answers if answer not in options]
            raise ValueError(f"Group {group_number} has an incomplete or duplicate answer mapping: {missing}")

        questions.append({
            "id": f"professional-english-matching-{group_number:02d}",
            "course": "专业外语",
            "topic": "匹配题",
            "subtopic": "CH1~CH9练习",
            "source": "ch1~ch9练习题.xlsx",
            "source_stem": f"匹配题第{group_number}组",
            "number": group_number,
            "type": "matching",
            "text": "请为每条定义选择对应的计算机术语。",
            "matchingPairs": [
                {"prompt": prompt, "answer": answer}
                for prompt, answer in zip(prompts, answers)
            ],
            "matchingOptions": list(dict.fromkeys(options)),
        })
    return questions


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: python tools/import-professional-english-matching.py <source.xlsx>")
    source = Path(sys.argv[1])
    questions = build_questions(read_matching_groups(source))
    output = ROOT / "questions_professional_english_matching.js"
    output.write_text(
        "// Generated by tools/import-professional-english-matching.py.\n"
        "window.QUESTION_BANK = window.QUESTION_BANK || [];\n"
        "window.QUESTION_BANK.push(..."
        + json.dumps(questions, ensure_ascii=False, separators=(",", ":"))
        + ");\n",
        encoding="utf-8",
    )
    print(f"Imported {len(questions)} questions with "
          f"{sum(len(question['matchingPairs']) for question in questions)} pairs into {output.name}")


if __name__ == "__main__":
    main()
