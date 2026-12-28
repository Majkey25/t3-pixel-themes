"""Verify that streaming preserves deterministic downloads."""
from hashlib import sha256
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

import build


class PackageTests(TestCase):
    def test_multiple_chunks_match_a_single_write(self):
        files = {"INSTALL.md": b"guide", "LICENSE": b"terms",
                 "themes/sample.webp": bytes(range(256)) * 513}
        expected = BytesIO()
        with ZipFile(expected, "w") as archive:
            for name, data in files.items():
                entry = ZipInfo(name)
                entry.external_attr = 0o100644 << 16
                archive.writestr(entry, data, compress_type=ZIP_DEFLATED)

        with TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "themes").mkdir()
            for name, data in files.items():
                (root / name).write_bytes(data)
            with patch.multiple(build, ROOT=root, DOWNLOADS=root):
                checksum = build.package("sample", [root / "themes/sample.webp"])
            self.assertEqual((root / "sample.zip").read_bytes(), expected.getvalue())
            self.assertEqual(checksum, f"{sha256(expected.getvalue()).hexdigest()}  sample.zip\n")
