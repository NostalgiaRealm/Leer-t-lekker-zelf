"""One-time, project-local setup of the pinned SWF parser and decompiler utilities."""

import json
import shutil
import subprocess
import time
import tomllib
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha1, sha256
from pathlib import Path

PIN = "532277c23df471aaa4a0c7709e7a25f45bc53836"
W = Path("work/scripts")
R = W / "ruffle"


def get(url):
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=45) as f:
                return f.read()
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def parser():
    R.mkdir(parents=True, exist_ok=True)
    index = R / "git-files.json"
    if not index.exists():
        tree = json.loads(
            get("https://api.github.com/repos/ruffle-rs/ruffle/git/trees/" + PIN + "?recursive=1")
        )
        assert not tree["truncated"]
        chosen = {
            x["path"]: x["sha"]
            for x in tree["tree"]
            if x["type"] == "blob"
            and (
                x["path"].startswith("swf/src/")
                or x["path"]
                in ("swf/Cargo.toml", "Cargo.toml", "LICENSE.md", "LICENSE-MIT", "LICENSE-APACHE")
            )
        }
        index.write_text(json.dumps(chosen, indent=2) + "\n")

    def item(pair):
        path, git = pair
        dest = R / (path if path != "Cargo.toml" else "root.toml")
        data = (
            dest.read_bytes()
            if dest.exists()
            else get("https://raw.githubusercontent.com/ruffle-rs/ruffle/" + PIN + "/" + path)
        )
        assert sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() == git, path
        dest.parent.mkdir(parents=True, exist_ok=True)
        if not dest.exists():
            dest.write_bytes(data)

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(item, json.loads(index.read_bytes()).items()))
    root = tomllib.loads((R / "root.toml").read_text())["workspace"]
    swf = tomllib.loads((R / "swf/Cargo.toml").read_text())
    lines = ["[workspace]", 'members = ["swf"]', 'resolver = "3"', "[workspace.package]"]
    lines += [k + " = " + json.dumps(v) for k, v in root["package"].items()]
    lines += ["[workspace.dependencies]"]
    lines += [
        k + " = " + json.dumps(root["dependencies"][k])
        for k, v in swf["dependencies"].items()
        if isinstance(v, dict) and v.get("workspace")
    ]
    lines += ["[workspace.lints.rust]", 'unsafe_code = "allow"']
    (R / "Cargo.toml").write_text("\n".join(lines) + "\n")
    dest = R / "swf/examples/probe.rs"
    dest.parent.mkdir(exist_ok=True)
    shutil.copyfile(Path(__file__).with_name("ruffle.rs"), dest)
    oldlock = Path(__file__).with_name("ruffle.lock")
    if oldlock.is_file():
        shutil.copyfile(oldlock, R / "Cargo.lock")
    subprocess.run(
        [
            "cargo",
            "build",
            "--quiet",
            "--jobs",
            "3",
            "--example",
            "probe",
            "--manifest-path",
            str(R / "swf/Cargo.toml"),
        ]
        + (["--locked"] if oldlock.is_file() else []),
        check=True,
    )


def ffdec():
    release = "ffdec_26.6.0.zip"
    path = W / release
    if not path.exists():
        path.write_bytes(
            get(
                "https://github.com/jindrapetrik/jpexs-decompiler/releases/download/version26.6.0/"
                + release
            )
        )
    assert (
        sha256(path.read_bytes()).hexdigest()
        == "91ca988d223ba111e0c73b70b2c4929e1d042083cae9c5be13bf605c5f5c2615"
    )
    with zipfile.ZipFile(path) as z:
        assert all(not Path(n).is_absolute() and ".." not in Path(n).parts for n in z.namelist())
        z.extractall(W / "ffdec")


if __name__ == "__main__":
    W.mkdir(exist_ok=True, parents=True)
    ffdec()
    parser()
