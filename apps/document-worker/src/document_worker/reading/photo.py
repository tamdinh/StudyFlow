"""Makes a photo of a page look like a scan: flat, upright, straight and evenly lit."""

import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import cv2
import numpy as np
from PIL import Image

cv2.setNumThreads(1)

type Pixels = np.ndarray[Any, np.dtype[np.uint8]]

MAX_SIDE = 4000
"""Pixels. Larger photos take longer and are not read better."""
SEARCH_SIDE = 900
"""Pixels. Enough to find the edges of a sheet of paper."""
MAX_TILT = 12.0
"""Degrees. More than that is not a crooked photo but a page on its side."""


def straighten(image: Image.Image) -> Image.Image:
    """The same page as if it had been scanned. Its colours stay as they are."""
    image = image.convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE), Image.Resampling.LANCZOS)
    pixels: Pixels = np.asarray(image)
    pixels = _cut_out_sheet(pixels)
    pixels = _set_upright(pixels)
    pixels = _set_straight(pixels)
    return Image.fromarray(pixels)


def black_on_white(image: Image.Image) -> Pixels:
    """Grey, without shadows and uneven light, for text recognition."""
    grey = np.asarray(image.convert("L"))
    # The paper alone: letters disappear when each place takes the brightest value around it.
    step = max(1, max(grey.shape) // 1000)
    small = cv2.resize(grey, None, fx=1 / step, fy=1 / step, interpolation=cv2.INTER_AREA)
    paper = cv2.medianBlur(cv2.dilate(small, np.ones((9, 9), np.uint8)), 31)
    paper = cv2.resize(paper, (grey.shape[1], grey.shape[0]), interpolation=cv2.INTER_LINEAR)
    even = cv2.divide(grey, np.maximum(paper, 1), scale=255)
    # Faint letters become darker, and the grain of the paper disappears.
    levels = np.clip((np.arange(256) - 40) * 255 / 170, 0, 255).astype(np.uint8)
    return np.asarray(cv2.LUT(cv2.GaussianBlur(even, (3, 3), 0), levels), dtype=np.uint8)


def _cut_out_sheet(pixels: Pixels) -> Pixels:
    """Finds a sheet of paper on something darker, and removes the perspective."""
    height, width = pixels.shape[:2]
    scale = SEARCH_SIDE / max(height, width)
    small = cv2.resize(pixels, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    grey = cv2.GaussianBlur(cv2.cvtColor(small, cv2.COLOR_RGB2GRAY), (5, 5), 0)
    area = grey.shape[0] * grey.shape[1]
    _, bright = cv2.threshold(grey, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
    edges = cv2.dilate(cv2.Canny(grey, 40, 120), np.ones((3, 3), np.uint8))
    best: Any = None
    best_size = area * 0.3
    for mask in (bright, edges):
        closed = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
        outlines, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for outline in outlines:
            hull = cv2.convexHull(outline)
            corners = cv2.approxPolyDP(hull, 0.02 * cv2.arcLength(hull, True), True)
            size = cv2.contourArea(corners)
            # The sheet has to fill its four corners, or this is something else.
            if len(corners) == 4 and size > best_size and cv2.contourArea(outline) > size * 0.9:
                best, best_size = corners.reshape(4, 2).astype(np.float32), size
    if best is None or best_size > area * 0.97:
        return pixels
    corners = best / scale
    total, difference = corners.sum(axis=1), corners[:, 0] - corners[:, 1]
    ordered = np.array(
        [
            corners[total.argmin()],
            corners[difference.argmax()],
            corners[total.argmax()],
            corners[difference.argmin()],
        ],
        dtype=np.float32,
    )
    top_left, top_right, bottom_right, bottom_left = ordered
    new_width = int(max(np.hypot(*(top_right - top_left)), np.hypot(*(bottom_right - bottom_left))))
    new_height = int(max(np.hypot(*(bottom_left - top_left)), np.hypot(*(bottom_right - top_right))))
    if min(new_width, new_height) < 200:
        return pixels
    # A little of the edge is lost rather than a dark line kept.
    target = np.array([[0, 0], [new_width, 0], [new_width, new_height], [0, new_height]], dtype=np.float32)
    matrix = cv2.getPerspectiveTransform(ordered, target)
    flat = cv2.warpPerspective(pixels, matrix, (new_width, new_height), flags=cv2.INTER_CUBIC)
    return np.asarray(flat, dtype=np.uint8)


def _set_upright(pixels: Pixels) -> Pixels:
    """Turns a page that lies on its side or stands on its head."""
    answer = _tesseract(pixels, 2400, "--psm", "0")
    turn = re.search(r"Rotate: (\d+)", answer)
    sure = re.search(r"Orientation confidence: ([\d.]+)", answer)
    # It cannot tell on a page with little text, and then says so by its confidence, or fails.
    if not turn or not sure or int(turn[1]) == 0:
        return pixels
    turned = np.rot90(pixels, k=-(int(turn[1]) // 90)).copy()
    # Drawings mislead it, so what it says has to make the page easier to read.
    return turned if _words_in(turned) > _words_in(pixels) else pixels


def _words_in(pixels: Pixels) -> float:
    """How much can be read, with a quick look."""
    total = 0.0
    for row in _tesseract(pixels, 1600, "-l", "vie", "--psm", "3", "tsv").splitlines()[1:]:
        cells = row.split("\t")
        if len(cells) == 12 and re.fullmatch(r"\w{3,}", cells[11]):
            total += max(0.0, float(cells[10]) - 50)
    return total


def _tesseract(pixels: Pixels, side: int, *options: str) -> str:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "page.png"
        page = Image.fromarray(black_on_white(Image.fromarray(pixels)))
        page.thumbnail((side, side))
        page.save(path)
        result = subprocess.run(
            ["tesseract", str(path), "stdout", "--dpi", "200", *options], capture_output=True, timeout=60
        )
    return result.stdout.decode(errors="replace")


def _set_straight(pixels: Pixels) -> Pixels:
    """Turns the page until its lines of text are level."""
    grey = black_on_white(Image.fromarray(pixels))
    scale = 1000 / max(grey.shape)
    small = cv2.resize(grey, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
    ink = (small < 160).astype(np.float32)
    height, width = ink.shape

    def sharpness(angle: float) -> float:
        # Level lines give rows that are full of ink beside rows that have none.
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1)
        rows = cv2.warpAffine(ink, matrix, (width, height)).sum(axis=1)
        return float((np.diff(rows) ** 2).sum())

    rough = max(np.arange(-MAX_TILT, MAX_TILT + 0.1, 1.0), key=sharpness)
    angle = float(max(np.arange(rough - 1, rough + 1.01, 0.1), key=sharpness))
    if abs(angle) < 0.15 or sharpness(angle) < sharpness(0) * 1.05:
        return pixels
    height, width = pixels.shape[:2]
    matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1)
    turned = cv2.warpAffine(
        pixels, matrix, (width, height), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE
    )
    return np.asarray(turned, dtype=np.uint8)
