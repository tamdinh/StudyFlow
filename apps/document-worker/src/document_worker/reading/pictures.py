"""Pictures as files that a browser can show, without what a camera hides in them."""

import warnings
from pathlib import Path

from PIL import Image, ImageOps

MAX_SIDE = 1600
# A whole page is kept larger, because people zoom into it to compare it with the questions.
PAGE_MAX_SIDE = 2400
# Refuse pictures that unpack to an enormous size, instead of only warning about them.
Image.MAX_IMAGE_PIXELS = 100_000_000
warnings.simplefilter("error", Image.DecompressionBombWarning)


def open_picture(path: Path) -> Image.Image:
    with Image.open(path, formats=["PNG", "JPEG", "GIF", "BMP", "TIFF"]) as image:
        upright = ImageOps.exif_transpose(image)
        if upright.mode in ("RGBA", "LA", "P"):
            # What is see-through would turn black.
            see_through = upright.convert("RGBA")
            page = Image.new("RGBA", see_through.size, "white")
            return Image.alpha_composite(page, see_through).convert("RGB")
        return upright.convert("RGB")


def save_picture(
    image: Image.Image, folder: Path, name: str, *, photo: bool, max_side: int = MAX_SIDE
) -> str:
    """Saves it and returns the file's name. A photo is a JPEG; a drawing keeps its thin lines."""
    small = image.copy()
    small.thumbnail((max_side, max_side))
    file_name = f"{name}.{'jpg' if photo else 'png'}"
    if photo:
        small.save(folder / file_name, quality=85)
    else:
        small.save(folder / file_name)
    return file_name
