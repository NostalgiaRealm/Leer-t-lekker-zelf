#!/usr/bin/env python3
"""Check sealed resource hashes/symlinks; Mach-O signatures are checked separately."""
import hashlib
import json
from pathlib import Path
import plistlib
import sys

bundle = Path(sys.argv[1]).resolve()
stage = json.loads(Path(sys.argv[2]).read_bytes())['files']
runtime = bundle / 'Contents/Resources/runtime'
sealed_runtime = set()
checked = {'resourceSeals': 0, 'resourceHashes': 0, 'symlinks': 0, 'nestedCodeReferences': 0}
for seal in sorted(bundle.rglob('CodeResources')):
    if seal.is_symlink() or seal.parent.name != '_CodeSignature':
        continue
    root = seal.parent.parent
    data = plistlib.loads(seal.read_bytes())
    checked['resourceSeals'] += 1
    for relative, record in data.get('files2', data.get('files', {})).items():
        resource = root / relative
        if isinstance(record, bytes):
            record = {'hash': record}
        if 'symlink' in record:
            assert resource.is_symlink() and str(resource.readlink()) == record['symlink'], relative
            checked['symlinks'] += 1
        for key, algorithm in [('hash', 'sha1'), ('hash2', 'sha256')]:
            if key in record:
                assert resource.is_file(), relative
                if algorithm == 'sha256' and resource.is_relative_to(runtime):
                    # verify.py just hashed all archived runtime members. Compare
                    # the CodeResources seals to those same validated digests.
                    name = resource.relative_to(runtime).as_posix()
                    actual = bytes.fromhex(stage[name]['sha256'])
                    assert resource.stat().st_size == stage[name]['size']
                    sealed_runtime.add(name)
                else:
                    with resource.open('rb') as stream:
                        actual = hashlib.file_digest(stream, algorithm).digest()
                assert actual == record[key], f'{algorithm} resource mismatch: {resource}'
                checked['resourceHashes'] += 1
        if 'cdhash' in record:
            assert resource.exists(), f'Missing nested code: {resource}'
            checked['nestedCodeReferences'] += 1
assert checked['resourceSeals'] > 0, 'No code resource seals found'
checked['sealedRuntimeFiles'] = len(sealed_runtime)
assert sealed_runtime == set(stage), 'Frozen game files are not sealed'
print(json.dumps(checked))
