"""
Braces that lie under or over a part of a formula, such as the one that counts "2×2×…×2". A file has them
as drawings or pictures, not as letters, so they are found by their shape on the picture of the page.
"""

from typing import Any

import cv2
import numpy as np

type Pixels = tuple[int, int, int, int]
"""Left, top, right, bottom."""


def find_braces(ink: np.ndarray[Any, Any], dpi: int) -> list[tuple[Pixels, bool]]:
    """Where each brace is, and whether it lies over its formula. It is erased from `ink`."""
    _, labels, stats, _ = cv2.connectedComponentsWithStats(ink.astype(np.uint8))
    found: list[tuple[Pixels, bool]] = []
    for label, (left, top, width, height, _) in enumerate(stats[1:].tolist(), start=1):
        # At least a centimetre wide, and much wider than it is high.
        if width < dpi * 0.4 or not dpi / 30 <= height <= dpi / 4 or width < height * 3:
            continue
        place = (slice(top, top + height), slice(left, left + width))
        shape = labels[place] == label
        is_over = _is_brace(shape[::-1])
        if is_over or _is_brace(shape):
            ink[place][shape] = False
            found.append(((left, top, left + width, top + height), is_over))
    return found


def _is_brace(shape: np.ndarray[Any, Any]) -> bool:
    """Whether it looks like ⏟: the ends turn up, the middle points down, and the arms between are level."""
    height, width = shape.shape
    if not shape.any(axis=0).all():
        return False
    # The first and the last row with ink, in each column.
    top = shape.argmax(axis=0)
    bottom = height - 1 - shape[::-1].argmax(axis=0)

    def columns(start: float, end: float) -> slice:
        return slice(int(width * start), max(int(width * start) + 1, int(width * end)))

    ends = (columns(0, 0.02), columns(0.98, 1))
    arms = (columns(0.2, 0.35), columns(0.65, 0.8))
    return bool(
        all(top[end].min() <= height * 0.2 for end in ends)
        and bottom[columns(0.45, 0.55)].max() >= height * 0.8
        and all(top[arm].min() >= height * 0.2 and bottom[arm].max() <= height * 0.8 for arm in arms)
    )
