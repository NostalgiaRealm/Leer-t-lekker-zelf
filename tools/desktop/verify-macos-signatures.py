#!/usr/bin/env python3
"""Check ad-hoc Mach-O CodeDirectories, code pages, special slots and bundle links.

Structure definitions: Apple xnu/osfmk/kern/cs_blobs.h and
cctools/include/mach-o/loader.h. This is static integrity verification, not
Apple trust/Gatekeeper validation or a macOS execution test.
"""
import hashlib
import json
from pathlib import Path
import plistlib
import struct
import sys

MAGICS = {b'\xce\xfa\xed\xfe', b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xce', b'\xfe\xed\xfa\xcf',
          b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca', b'\xca\xfe\xba\xbf', b'\xbf\xba\xfe\xca'}
HASHES = {1: ('sha1', 20), 2: ('sha256', 32), 3: ('sha256', 20), 4: ('sha384', 48)}


def unpack(format_string, data, offset=0):
    return struct.unpack_from(format_string, data, offset)


def slices(data):
    magic = bytes(data[:4])
    if magic in (b'\xca\xfe\xba\xbe', b'\xbe\xba\xfe\xca', b'\xca\xfe\xba\xbf', b'\xbf\xba\xfe\xca'):
        endian = '>' if magic[0] == 0xca else '<'
        wide = magic in (b'\xca\xfe\xba\xbf', b'\xbf\xba\xfe\xca')
        count, = unpack(endian + 'I', data, 4)
        for index in range(count):
            values = unpack(endian + ('IIQQII' if wide else 'IIIII'), data, 8 + index * (32 if wide else 20))
            start, size = values[2:4]
            assert start + size <= len(data)
            yield data[start:start + size]
    else:
        yield data


def check_binary(filename):
    data = memoryview(filename.read_bytes())
    result = {'path': str(filename), 'architectures': [], 'codePages': 0, 'specialSlots': 0, 'cdhashes': []}
    for image in slices(data):
        magic = bytes(image[:4])
        endian = '<' if magic[:1] in (b'\xce', b'\xcf') else '>'
        wide = magic in (b'\xcf\xfa\xed\xfe', b'\xfe\xed\xfa\xcf')
        assert magic in MAGICS
        cpu, subtype, filetype, count, command_bytes = unpack(endian + 'IIIII', image, 4)
        command_offset = 32 if wide else 28
        commands_end = command_offset + command_bytes
        signature_locations = []
        for _ in range(count):
            command, size = unpack(endian + 'II', image, command_offset)
            assert size >= 8 and command_offset + size <= commands_end <= len(image)
            if command == 0x1d:  # LC_CODE_SIGNATURE
                signature_locations.append(unpack(endian + 'II', image, command_offset + 8))
            command_offset += size
        assert len(signature_locations) == 1, f'Missing/duplicate signature: {filename}'
        signature_offset, signature_size = signature_locations[0]
        assert signature_offset + signature_size <= len(image)
        signature = image[signature_offset:signature_offset + signature_size]
        magic_number, length, blob_count = unpack('>III', signature)
        assert magic_number == 0xfade0cc0 and length <= signature_size
        assert not any(signature[length:]), f'Nonzero padding after signature: {filename}'
        blobs = {}
        for index in range(blob_count):
            slot, offset = unpack('>II', signature, 12 + index * 8)
            blob_magic, blob_size = unpack('>II', signature, offset)
            assert offset >= 12 + blob_count * 8 and offset + blob_size <= length
            assert slot not in blobs
            blobs[slot] = signature[offset:offset + blob_size]
        assert 0 in blobs
        if 0x10000 in blobs:
            assert bytes(blobs[0x10000]) == struct.pack('>II', 0xfade0b01, 8), 'Expected ad-hoc empty CMS'
        architecture = {'cpuType': cpu, 'cpuSubtype': subtype, 'codeDirectories': []}
        for slot, directory in blobs.items():
            if slot != 0 and not 0x1000 <= slot < 0x1005:
                continue
            magic_number, length, version, flags, hash_offset, identifier_offset, special_count, page_count, code_limit = unpack('>9I', directory)
            hash_size, hash_type, platform, page_power = unpack('>4B', directory, 36)
            assert magic_number == 0xfade0c02 and flags & 2, 'Expected ad-hoc CodeDirectory'
            algorithm, expected_hash_size = HASHES[hash_type]
            assert hash_size == expected_hash_size
            assert version < 0x20100 or unpack('>I', directory, 44)[0] == 0, 'Scatter vectors are unsupported'
            if version >= 0x20300:
                limit64, = unpack('>Q', directory, 56)
                if limit64:
                    code_limit = limit64
            assert code_limit == signature_offset, f'Unsigned gap before signature: {filename}'
            page_size = 1 << page_power if page_power else code_limit
            assert page_count == (code_limit + page_size - 1) // page_size
            assert hash_offset - special_count * hash_size >= 0
            assert hash_offset + page_count * hash_size <= len(directory)

            def digest(value):
                return hashlib.new(algorithm, value).digest()[:hash_size]

            for index in range(page_count):
                start = index * page_size
                expected = directory[hash_offset + index * hash_size:hash_offset + (index + 1) * hash_size]
                assert digest(image[start:min(start + page_size, code_limit)]) == expected, f'Code page {index} differs: {filename}'
            for special_slot in range(1, special_count + 1):
                expected = directory[hash_offset - special_slot * hash_size:hash_offset - (special_slot - 1) * hash_size]
                if not any(expected):
                    continue
                if special_slot in blobs:
                    assert digest(blobs[special_slot]) == expected, f'Special slot {special_slot} differs: {filename}'
                else:
                    assert special_slot in (1, 3), f'Unknown external special slot {special_slot}'
                    if special_slot == 1:
                        candidates = [filename.parent / 'Info.plist', filename.parent.parent / 'Info.plist', filename.parent / 'Resources/Info.plist']
                    else:
                        candidates = [filename.parent / '_CodeSignature/CodeResources', filename.parent.parent / '_CodeSignature/CodeResources']
                    assert any(candidate.is_file() and digest(candidate.read_bytes()) == expected for candidate in candidates), f'External slot {special_slot} differs: {filename}'
                result['specialSlots'] += 1
            identifier = bytes(directory[identifier_offset:]).split(b'\0', 1)[0].decode()
            cdhash = hashlib.new(algorithm, directory).digest()[:20].hex()
            result['cdhashes'].append(cdhash)
            result['codePages'] += page_count
            architecture['codeDirectories'].append({'identifier': identifier, 'flags': flags, 'hashType': hash_type, 'pages': page_count, 'cdhash': cdhash})
            if filename.parent.name == 'MacOS' and filename.parent.parent.name == 'Contents':
                assert flags & 0x10000, f'App executable lacks hardened runtime flag: {filename}'
                assert 5 in blobs and 7 in blobs, f'Missing JIT entitlements: {filename}'
                entitlements = plistlib.loads(bytes(blobs[5][8:]))
                for entitlement in ('allow-jit', 'allow-unsigned-executable-memory', 'disable-library-validation'):
                    assert entitlements.get(f'com.apple.security.cs.{entitlement}') is True
        result['architectures'].append(architecture)
    return result


def main(bundle):
    binaries = []
    for filename in sorted(bundle.rglob('*')):
        if filename.is_symlink() or not filename.is_file():
            continue
        with filename.open('rb') as stream:
            if stream.read(4) not in MAGICS:
                continue
        result = check_binary(filename)
        result['path'] = str(filename.relative_to(bundle))
        binaries.append(result)
    assert binaries, 'No Mach-O binaries found'
    by_path = {(bundle / item['path']).resolve(): item for item in binaries}
    nested_links = 0
    for seal in sorted(bundle.rglob('CodeResources')):
        if seal.is_symlink() or seal.parent.name != '_CodeSignature':
            continue
        root = seal.parent.parent
        for relative, record in plistlib.loads(seal.read_bytes()).get('files2', {}).items():
            if not isinstance(record, dict) or 'cdhash' not in record:
                continue
            target = root / relative
            if target.is_dir():
                if (target / 'Contents/Info.plist').exists():
                    info = plistlib.loads((target / 'Contents/Info.plist').read_bytes())
                    target = target / 'Contents/MacOS' / info['CFBundleExecutable']
                else:
                    info = plistlib.loads((target / 'Resources/Info.plist').read_bytes())
                    target = target / info['CFBundleExecutable']
            assert record['cdhash'].hex() in by_path[target.resolve()]['cdhashes'], f'Nested code seal differs: {target}'
            nested_links += 1
    return {'status': 'passed', 'method': 'Independent CodeDirectory code-page and special-slot hashes; ad-hoc CMS structure; JIT entitlements; nested CodeResources cdhash links',
            'appleTrustValidation': False, 'codePages': sum(item['codePages'] for item in binaries),
            'specialSlots': sum(item['specialSlots'] for item in binaries), 'nestedCodeLinks': nested_links, 'binaries': binaries}


if __name__ == '__main__':
    print(json.dumps(main(Path(sys.argv[1]).resolve()), indent=2))
