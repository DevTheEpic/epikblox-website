"""Mount the media appended to a packaged Studio executable into its per-user cache."""
from hashlib import sha256
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import os
import re

PREFIX = b"EPIKBLOX_MEDIA:"
LIMIT = 256 * 1024 * 1024


def digest_file(digest, name, checksum):
    digest.update(name.encode("utf-8") + b"\0" + checksum)


def mount(executable, destination):
    with ZipFile(executable) as archive:
        if not re.fullmatch(PREFIX + b"[0-9a-f]{64}", archive.comment):
            raise ValueError("Invalid Studio media manifest")
        revision = archive.comment[len(PREFIX):].decode("ascii")
        if destination.name != revision:
            raise ValueError("Studio media revision mismatch")
        if (destination / "ready").is_file():
            return
        destination.parent.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(prefix="mount-", dir=destination.parent) as temporary:
            staged = Path(temporary) / "media"
            staged.mkdir()
            digest = sha256()
            total = 0
            names = set()
            for info in sorted(archive.infolist(), key=lambda item: item.filename):
                name = info.filename
                parts = PurePosixPath(name).parts
                if (not parts or name != "/".join(parts) or name.startswith("/") or
                    any(p.startswith(".") or not re.fullmatch(r"[A-Za-z0-9 _.-]+", p) for p in parts) or
                    name.casefold() in names or info.is_dir() or len(names) >= 4096):
                    raise ValueError("Invalid Studio media filename")
                names.add(name.casefold())
                total += info.file_size
                if total > LIMIT:
                    raise ValueError("Studio media too large")
                target = staged.joinpath(*parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                checksum = sha256()
                with archive.open(info) as source, target.open("xb") as output:
                    while block := source.read(65536):
                        checksum.update(block)
                        output.write(block)
                digest_file(digest, name, checksum.digest())
            if digest.hexdigest() != revision:
                raise ValueError("Studio media checksum mismatch")
            (staged / "ready").write_text(revision, encoding="ascii")
            try:
                os.rename(staged, destination)
            except OSError:
                if not (destination / "ready").is_file():
                    raise
