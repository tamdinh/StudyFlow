"""
Letters of the fonts Symbol and MT Extra, which Word and MathType use for mathematics. A PDF names them by
their place in the font instead of by what they show, and "9×12" would lose its sign without a word.
"""

from typing import Any

# Places 0x22 to 0xFE of Adobe's Symbol encoding, where they differ from ASCII.
_SYMBOL = {
    0x22: "∀", 0x24: "∃", 0x27: "∋", 0x2A: "∗", 0x2D: "−", 0x40: "≅",
    **dict(zip(range(0x41, 0x5B), "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ", strict=True)),
    0x5C: "∴", 0x5E: "⊥",
    **dict(zip(range(0x61, 0x7B), "αβχδεφγηιϕκλμνοπθρστυϖωξψζ", strict=True)),
    0x7E: "∼", 0xA1: "ϒ", 0xA2: "′", 0xA3: "≤", 0xA4: "/", 0xA5: "∞", 0xA6: "ƒ", 0xA7: "♣", 0xA8: "♦",
    0xA9: "♥", 0xAA: "♠", 0xAB: "↔", 0xAC: "←", 0xAD: "↑", 0xAE: "→", 0xAF: "↓", 0xB0: "°", 0xB1: "±",
    0xB2: "″", 0xB3: "≥", 0xB4: "×", 0xB5: "∝", 0xB6: "∂", 0xB7: "•", 0xB8: "÷", 0xB9: "≠", 0xBA: "≡",
    0xBB: "≈", 0xBC: "…", 0xC0: "ℵ", 0xC1: "ℑ", 0xC2: "ℜ", 0xC3: "℘", 0xC4: "⊗", 0xC5: "⊕", 0xC6: "∅",
    0xC7: "∩", 0xC8: "∪", 0xC9: "⊃", 0xCA: "⊇", 0xCB: "⊄", 0xCC: "⊂", 0xCD: "⊆", 0xCE: "∈", 0xCF: "∉",
    0xD0: "∠", 0xD1: "∇", 0xD5: "∏", 0xD6: "√", 0xD7: "⋅", 0xD8: "¬", 0xD9: "∧", 0xDA: "∨", 0xDB: "⇔",
    0xDC: "⇐", 0xDD: "⇑", 0xDE: "⇒", 0xDF: "⇓", 0xE0: "◊", 0xE5: "∑", 0xF2: "∫",
}  # fmt: skip
# Brackets that are drawn in several pieces: one piece stands for all of them.
_SYMBOL |= {0xE6: "(", 0xE9: "[", 0xEC: "{", 0xF6: ")", 0xF9: "]", 0xFC: "}"}
_PIECES = {0xE7, 0xE8, 0xEA, 0xEB, 0xED, 0xEE, 0xEF, 0xF7, 0xF8, 0xFA, 0xFB, 0xFD, 0xFE}
_EXTRA = {0x4B: "…", 0x4C: "⋯", 0x4D: "⋮", 0x4F: "⋱", 0x6C: "ℓ", 0x6D: "∓", 0x50: "∥", 0x44: "Δ"}
_LIGATURES = {"ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl"}


def meaning(char: dict[str, Any]) -> str:
    """What a letter of a PDF shows. "[?]" when only its picture could tell."""
    text: str = char["text"]
    if text in _LIGATURES:
        return _LIGATURES[text]
    if len(text) != 1 or not 0xE000 <= ord(text) <= 0xF8FF:
        return text
    place = ord(text) - 0xF000
    font = str(char.get("fontname", "")).replace("-", "").replace(" ", "").lower()
    if "extra" in font:
        # Braces under and over a formula come in pieces too.
        return _EXTRA.get(place, "")
    if "symbol" in font:
        return "" if place in _PIECES else _SYMBOL.get(place, chr(place) if 0x20 <= place < 0x7F else "[?]")
    if "wingding" in font or "webding" in font:
        # Bullets, boxes to tick and telephones.
        return "•"
    return "[?]"
