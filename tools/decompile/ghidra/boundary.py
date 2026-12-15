"""Check the remaining Spanish launcher prologue in an isolated project copy."""

import os
import shutil
import subprocess
import tempfile
from pathlib import Path

import pefile
from batch import (
    GHIDRA,
    NATIVE,
    SCRIPTS,
    WORK,
    digest,
    ghpath,
    jvm_options,
    read,
    require,
    write,
)

KEY = "6e7de8d96b3f37ea"
PRIMARY = NATIVE / KEY
OUT = NATIVE / "review" / KEY
LOG = WORK / "logs" / ("boundary-" + KEY + ".log")


def main():
    rec = read(PRIMARY / "verified.json")
    path = Path(rec["path"])
    require(digest(path) == rec["sha256"], path)
    with pefile.PE(str(path), fast_load=True) as image:
        body = image.get_data(0x24E57, 86)
        require(
            body.startswith(bytes.fromhex("558bec8b45105333db3bc37402"))
            and body.endswith(bytes.fromhex("5b5dc20c00")),
            KEY,
        )
    OUT.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="boundary-", dir=WORK) as tmp:
        stage = Path(tmp).resolve().relative_to(Path.cwd())
        database = stage / "project"
        shutil.copytree(PRIMARY / "project", database)
        args = [
            str(GHIDRA),
            ghpath(database),
            KEY,
            "-process",
            rec["summary"]["program"],
            "-readOnly",
            "-noanalysis",
            "-max-cpu",
            "2",
            "-scriptPath",
            ghpath(SCRIPTS / "review"),
            "-postScript",
            "RecoverMessage.java",
            rec["sha256"],
            ghpath(stage),
        ]
        with LOG.open("wb") as stream:
            subprocess.run(
                args,
                env=dict(
                    os.environ,
                    GHIDRA_HEADLESS_MAXMEM="1500M",
                    GHIDRA_HEADLESS_JAVA_OPTIONS=jvm_options(2, "boundary"),
                ),
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=True,
            )
        require("MESSAGE COMPLETE" in LOG.read_text(errors="replace"), LOG)
        (stage / "decompiled.c").replace(OUT / "decompiled.c")
    write(
        OUT / "verified.json",
        {
            "id": KEY,
            "sha256": rec["sha256"],
            "primary_fragment": "00424e64",
            "alternate_entry": "00424e57",
            "end_inclusive": "00424eac",
            "body": body.hex(),
            "decompiled_sha256": digest(OUT / "decompiled.c"),
        },
    )


if __name__ == "__main__":
    main()
