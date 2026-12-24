"""A page that is a picture, from a scanner or a camera."""

from pathlib import Path

from PIL import Image

from ..model import Page, PictureLayout, TableLayout
from .ocr import recognise
from .photo import straighten
from .pictures import PAGE_MAX_SIDE, save_picture


def read_scan(
    image: Image.Image,
    number: int,
    folder: Path,
    pictures: dict[str, str],
    layouts: dict[str, PictureLayout],
    tables: list[TableLayout],
) -> Page:
    """Adds the drawings on the page to `pictures`, and how the page shows things to the other two."""
    image = straighten(image)
    scan = recognise(image, first_picture=len(pictures) + 1)
    for name, region in scan.drawings.items():
        left, top = region.x * image.width, region.y * image.height
        right, bottom = left + region.width * image.width, top + region.height * image.height
        cut = image.crop((int(left), int(top), int(right) + 1, int(bottom) + 1))
        pictures[name] = save_picture(cut, folder, name, photo=False)
    layouts.update(scan.layouts)
    tables.extend(scan.tables)
    return Page(
        number=number,
        lines=scan.lines,
        image=save_picture(image, folder, f"page-{number}", photo=True, max_side=PAGE_MAX_SIDE),
        scanned_accuracy=scan.accuracy,
    )
