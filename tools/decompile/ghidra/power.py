"""Revisit the js32.dll x87 helper in a temporary project copy."""

import hashlib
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

KEY = "5c0183313682de67"
PRIMARY = NATIVE / KEY
OUT = NATIVE / "review" / KEY
LOG = WORK / "logs" / ("pow-" + KEY + ".log")


def retry(rec):
    with tempfile.TemporaryDirectory(prefix="power-", dir=WORK) as tmp:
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
            ghpath(SCRIPTS / "math"),
            "-postScript",
            "RecoverPower.java",
            rec["sha256"],
            ghpath(stage),
        ]
        with LOG.open("wb") as stream:
            subprocess.run(
                args,
                env=dict(
                    os.environ,
                    GHIDRA_HEADLESS_MAXMEM="1500M",
                    GHIDRA_HEADLESS_JAVA_OPTIONS=jvm_options(2, "power"),
                ),
                stdout=stream,
                stderr=subprocess.STDOUT,
                check=True,
            )
        require("POWER COMPLETE" in LOG.read_text(errors="replace"), LOG)
        (stage / "decompiled.c").replace(OUT / "decompiled.c")


def main():
    rec = read(PRIMARY / "verified.json")
    path = Path(rec["path"])
    require(digest(path) == rec["sha256"], path)
    with pefile.PE(str(path), fast_load=True) as image:
        body = image.get_data(0x35252, 467)
        checksum = hashlib.sha256(body).hexdigest()
        require(
            checksum == "ef14714dace9ae75757f09e070488738db591b5c8ad4b1633a39d6ec62c484c4", checksum
        )
        require(image.get_data(0x4AB78, 4) == b"pow\0", path)
        require(image.get_data(0x4AB70, 8) == bytes.fromhex("000000000000e03f"), path)
    OUT.mkdir(exist_ok=True, parents=True)
    retry(rec)
    artifacts = {
        p.name: digest(p)
        for p in sorted(OUT.iterdir())
        if p.is_file() and p.name != "verified.json"
    }
    write(
        OUT / "verified.json",
        {
            "id": KEY,
            "sha256": rec["sha256"],
            "function": "10035252",
            "body_sha256": checksum,
            "artifacts": artifacts,
        },
    )


if __name__ == "__main__":
    main()
