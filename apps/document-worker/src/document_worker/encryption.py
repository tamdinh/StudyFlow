"""
Backups are encrypted with a password, in the OpenPGP format. So they can be opened without this
program too: `gpg --decrypt`.
"""

import subprocess
import tempfile
from pathlib import Path
from types import TracebackType


class Cipher:
    """One gpg home, and one agent, for everything that is done with one password."""

    def __init__(self, password: str) -> None:
        self._password = password.encode()

    def __enter__(self) -> "Cipher":
        self._home = tempfile.TemporaryDirectory(prefix="gpg-")
        return self

    def __exit__(
        self, kind: type[BaseException] | None, error: BaseException | None, trace: TracebackType | None
    ) -> None:
        subprocess.run(["gpgconf", "--homedir", self._home.name, "--kill", "all"], capture_output=True)
        self._home.cleanup()

    def encrypt(self, source: Path, target: Path) -> None:
        # What goes in is compressed already.
        self._gpg(
            ["--symmetric", "--cipher-algo", "AES256", "--s2k-digest-algo", "SHA512", "-z", "0"],
            source,
            target,
        )

    def decrypt(self, source: Path, target: Path) -> None:
        """Raises `subprocess.CalledProcessError` for a wrong password or a changed file."""
        self._gpg(["--decrypt"], source, target)

    def _gpg(self, action: list[str], source: Path, target: Path) -> None:
        options = ["--homedir", self._home.name, "--batch", "--quiet", "--yes", "--no-symkey-cache"]
        # The password goes in through the standard input, so that no list of processes shows it.
        options += ["--pinentry-mode", "loopback", "--passphrase-fd", "0", "--output", str(target)]
        subprocess.run(
            ["gpg", *options, *action, str(source)], input=self._password, check=True, capture_output=True
        )
