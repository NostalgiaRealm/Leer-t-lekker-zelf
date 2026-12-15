"""Reviewed metadata in the pinned freeze. Default to private, including new files."""
import re
from frozen import MANIFEST

# No standalone binaries, registration-bearing projects, personal save data, original
# strings, raw game scripts, data sections, PE listings or unreviewed research logs.
EXACT = set("""
README.md COVERAGE.md LLM_GUIDE.md verification.json
inputs/verification.json inputs/releases.json
index/native-inventory.json index/native-counts.json index/pe-batch.json index/pe-representatives.json
authorware/README.md authorware/containers.json authorware/correspondence.json
authorware/exceptions.json authorware/media-stats.json authorware/media-report.json.gz
authorware/report.json.gz authorware/pairs.json authorware/stats.json
authorware/title-hashes.json authorware/verification.json
scripts/README.md scripts/verification.json scripts/extensions.json
scripts/swf/ruffle.json scripts/swf/bitmap-order.json scripts/director/probe.json
issues/README.md issues/activity-list.json issues/binding-review.json issues/binding-summary.json
issues/bindings.json.gz issues/comparison.json issues/match-up.json
native/README.md native/audit.json native/coverage.json native/gaps.json native/handlers.tsv
native/lookup.json native/lookup.tsv native/saved/coverage.json native/supplements/coverage.json
native/packed/README.md native/packed/analysis-images.json native/packed/coverage.json
native/packed/gaps.json native/packed/lookup.json native/packed/lookup.tsv
native/packed/saved/coverage.json native/packed/supplements/coverage.json
native/review/5c0183313682de67/README.md native/review/5c0183313682de67/decompiled.c
ne/coverage.json ne/manual-recovery.md ne/segments.json
pe/anomalies.json pe/builtins.json pe/evidence.json pe/full-handler-coverage.json pe/import-audit.json
pe/interpreter.md pe/linear.json pe/native-functions.json pe/primary-handler-coverage.json pe/tables.json
""".split()) | {MANIFEST}

MATCH = re.compile(
    r"(?:"
    r"issues/activities/[a-f0-9]{64}\.json\.gz"
    r"|authorware/(?:media|records)/[a-f0-9]{64}\.json\.gz"
    r"|authorware/pairs/[a-f0-9]{64}-[a-f0-9]{64}\.json\.gz"
    r"|pe/tables/[a-f0-9]{16}\.json\.gz"
    r"|pe/handlers-[a-f0-9]{16}\.json"
    r"|(?:native/(?:packed/)?|ne/)[a-f0-9]{16}/(?:verified\.json|summary\.json|"
    r"recovered_functions\.tsv|(?:calls|imports|exports|functions|noreturn_functions|"
    r"instructions_outside_functions|sections|unreachable_after_noreturn)\.csv)"
    r"|native/(?:packed/)?(?:saved|supplements)/[a-f0-9]{16}/(?:functions|references)\.tsv"
    r")"
)


def projection(rows):
    return {p: row for p, row in rows.items() if p in EXACT or MATCH.fullmatch(p)}
