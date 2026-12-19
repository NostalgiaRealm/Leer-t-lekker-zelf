"""Check the staged puzzle award sequences against the supplied Authorware players.

Run from the project root after regenerating the control pages.
"""

import base64
import hashlib
import json
from pathlib import Path
import re
import runpy
import zlib

generator = runpy.run_path(str(Path(__file__).with_name('toolbar-repair.py')))
from containers import directory, header, read_record
from project import ROOT_FIELDS, DIRECTORY, ICON


def control_pages(file):
    encoded = file.read_text().split('export const toolbarPages = ')[1]
    result = json.loads(re.sub(r',\s*([\]}])', r'\1', encoded.rstrip().removesuffix(';')))
    return {k: {pos: base64.b64decode(raw) for pos, raw in v} for k, v in result.items()}


def check_player(key, patches, branches, separate):
    raw = (generator['OBJECTS'] / key[:2] / key).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == key
    records = {r[0]: r for r in directory(raw, header(raw))}
    root = ROOT_FIELDS.unpack(read_record(raw, records[1]))
    pages = {}

    def icon(number, patched):
        record = records[root[94 + 4*(number // 256)]]
        assert record[1] == 36 and record[5] == 1
        pos = record[2]
        if pos not in pages:
            cd = read_record(raw, record)
            if pos in patches:
                assert len(patches[pos]) == record[3]
                mounted = zlib.decompress(patches[pos])
                assert len(mounted) == len(cd)
            else:
                mounted = cd
            pages[pos] = (cd, mounted)
        data = pages[pos][patched]
        return ICON.unpack_from(data, DIRECTORY.unpack_from(data)[number % 256])

    def children(parent, patched):
        result = []
        current = icon(parent, patched)[3]
        while current:
            assert current not in result, (key, 'loop', parent, current)
            result.append(current)
            _, actual, current, _ = icon(current, patched)
            assert actual == parent, (key, actual, parent)
        return result

    for ptr, offset, start, first, last, following, end in branches:
        parent = icon(last, False)[1]
        assert offset in (6, 8)
        original = children(parent, False)
        result = children(parent, True)
        assert icon(ptr, False)[offset//2 - 1] == start
        assert icon(end, False)[2] == first
        assert icon(last, False)[2] == following
        # The original contains one assignment or a flag and an assignment.
        # Move exactly those entries. Compare the entire sibling list to
        # catch dropped narration, lost animation and unintentional repeats.
        old = original.index(first)
        stop = original.index(last) + 1
        at = original.index(start)
        assert at < old and stop - old in (1, 2)
        assert original[old - 1] == end
        expected = original[:at] + original[old:stop] + original[at:old] + original[stop:]
        assert result == expected, (key, parent, result, expected)
        assert icon(parent, True)[:3] == icon(parent, False)[:3]
    if separate:
        win, helper = separate
        old_win = children(win, False)
        old_helper = children(helper, False)
        assert old_helper[:2] == [helper + 1, helper + 2]
        assert children(win, True) == old_helper[:2] + old_win
        assert children(helper, True) == old_helper[2:]
        for parent in (win, helper):
            assert icon(parent, True)[:3] == icon(parent, False)[:3]


if __name__ == '__main__':
    order = generator['PRIZE_ORDER']
    separate = generator['MILLY_4_PRIZE']
    mounted = control_pages(generator['ROOT'] / 'source/content/toolbar-pages.js')
    assert len(order) == 285 and sum(map(len, order.values())) == 616
    assert len(separate) == 7
    for digest in sorted(order.keys() | separate.keys()):
        check_player(digest, mounted[digest], order.get(digest, ()), separate.get(digest))
    print('Checked 616 direct award paths and 7 issue 4 helpers')
