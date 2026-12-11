import hashlib
from pathlib import Path
import tempfile
import unittest

from host_contract import match_modules


class ModuleContractTest(unittest.TestCase):
    directory = "apps/server/dist/client/assets/"
    original = "Chat-ABC_1234.js"
    provider = "Quota-ABcd1234.js"
    renamed = "Quota-rEROLL-1.js"
    data = b"export const quota=1"

    def resolve(self, modules):
        tree = {"files": {}}
        folder = tree
        for part in self.directory.rstrip("/").split("/"):
            folder = folder["files"].setdefault(part, {"files": {}})
        contracts = {
            self.directory + self.original: hashlib.sha256(b'import "./Quota-HASH.js"').hexdigest(),
            self.directory + self.provider: hashlib.sha256(self.data).hexdigest(),
        }
        with tempfile.TemporaryDirectory() as directory:
            archive = Path(directory) / "fixture"
            with archive.open("wb") as file:
                for name, content in modules.items():
                    folder["files"][name] = {"offset":str(file.tell()), "size":len(content)}
                    file.write(content)
            return match_modules(archive, tree, 0, contracts)

    def test_same_code_and_renamed_dependency(self):
        mapping = self.resolve({self.original:b'import "./Quota-rEROLL-1.js"', self.renamed:self.data,
                                "Unrelated-extra.js":b"changed"})
        self.assertEqual(mapping[self.directory + self.provider], self.directory + self.renamed)

    def test_stale_import_changed_implementation_and_ambiguous_modules(self):
        importer = b'import "./Quota-ABcd1234.js"'
        for files in [{self.renamed:self.data}, {self.provider:b"export const quota=2"},
                      {self.provider:self.data, self.renamed:self.data}]:
            with self.subTest(files=tuple(files)):
                self.assertIsNone(self.resolve({self.original:importer, **files}))
