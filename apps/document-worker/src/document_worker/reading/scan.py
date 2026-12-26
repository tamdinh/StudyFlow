"""A page that is a picture, from a scanner or a camera."""

from pathlib import Path

from PIL import Image

from ..model import Page, PictureLayout, Region, TableLayout
from .ocr import recognise
from .photo import straighten
from .pictures import PAGE_MAX_SIDE, blank_outside, pixels_of, save_picture


def read_scan(
    image: Image.Image,
    number: int,
    folder: Path,
    pictures: dict[str, str],
    layouts: dict[str, PictureLayout],
    tables: list[TableLayout],
) -> Page:
    """Adds the drawings on the page to `pictures`, and how the page shows things to the other two."""
    return _recognised(straighten(image), number, folder, pictures, layouts, tables)


def read_part_of_scan(
    image: Image.Image,
    region: Region,
    folder: Path,
    pictures: dict[str, str],
    layouts: dict[str, PictureLayout],
    tables: list[TableLayout],
) -> Page:
    """
    As `read_scan`, but only what is in the region of a page that has been straightened before. The
    picture of the page is that part alone.
    """
    page = _recognised(blank_outside(image, region), 1, folder, pictures, layouts, tables)
    cut = image.crop(pixels_of(region, image))
    page.image = save_picture(cut, folder, "part", photo=True, max_side=PAGE_MAX_SIDE)
    return page


def _recognised(
    image: Image.Image,
    number: int,
    folder: Path,
    pictures: dict[str, str],
    layouts: dict[str, PictureLayout],
    tables: list[TableLayout],
) -> Page:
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
