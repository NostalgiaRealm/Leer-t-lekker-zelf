"""Decode the supplied CD Menu Studio project records from their matching Delphi loader."""

import struct
from collections import Counter
from pathlib import Path

from data import OUT, bytes_for, digest, from_ext, path, store, write

ROOT = OUT / "menu"
HANDLERS = ["OnClick", "OnDoubleClick", "OnMouseEnter", "OnMouseLeave"]


class Reader:
    def __init__(self, h):
        self.raw = bytes_for(h)
        self.pos = 0
        self.path = path(h)
        self.base = self.path.parent

    def take(self, n):
        end = self.pos + n
        assert end <= len(self.raw), (self.pos, n, self.path)
        b = self.raw[self.pos : end]
        self.pos = end
        return b

    def u(self, n=4):
        return int.from_bytes(self.take(n), "little")

    def fields(self, *widths):
        return [self.u(n) for n in widths]

    def string(self):
        return self.take(self.u()).decode("cp1252")

    def font(self):
        return {"name": self.string(), "color": self.u(), "size": self.u(), "style": self.u(1)}

    def picture(self):
        name = self.string()
        if not name:
            return None
        size = self.u()
        start = self.pos
        data = self.take(size)
        assert name in ("TPNGObject", "TJPEGImage")
        if name == "TPNGObject":
            assert data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB\x60\x82")
        else:
            assert data[:2] == b"\xff\xd8" and data[-2:] == b"\xff\xd9"
        h = digest(data)
        write(ROOT / "art" / h, data)
        return {"offset": start, "length": size, "type": name, "sha256": h}

    def actions(self):
        result = []
        for _ in range(self.u()):
            item = {
                "offset": self.pos,
                "command": self.u(1),
                "value": self.string(),
                "second": self.string(),
                "third": self.string(),
                "option": self.u(1),
                "mode": self.u(),
                "revision": self.u(),
            }
            if item["command"] == 0:
                target = self.base
                for part in item["value"].strip("\\").split("\\"):
                    assert part not in ("", ".", "..")
                    child = next(
                        (x for x in target.iterdir() if x.name.casefold() == part.casefold()), None
                    )
                    if child is None:
                        break
                    target = child
                else:
                    item["resolved"] = str(target)
                    item["sha256"] = digest(target.read_bytes())
            result.append(item)
        return result

    def component(self, expected):
        result = {
            "offset": self.pos,
            "revision": self.u(),
            "name": self.string(),
            "type": self.u(1),
        }
        assert [result[k] for k in ("revision", "name", "type")] == expected, (
            self.pos,
            result,
            expected,
        )
        result["handlers"] = {key: self.actions() for key in HANDLERS}
        k = result["type"]
        if k == 1:  # FUN_00503f78
            result.update(
                caption=self.string(),
                files=[self.string() for _ in range(3)],
                fonts=[self.font() for _ in range(3)],
                hint=self.string(),
                properties=self.fields(2, 1, 4, 1, 4, 1, 1),
            )
        elif k in (3, 11):  # FUN_00502670, FUN_004fef10
            result.update(properties=self.fields(2, 1, 1, 1, 1, 1))
            if k == 11:
                result["extra"] = self.u()
            result["hint"] = self.string()
            if k == 3:
                result["file"] = self.string()
            else:
                result.update(
                    caption=self.string(),
                    font=self.font(),
                    effects=self.fields(4, 4, 4, 1, 4, 1, 4, 1, 1, 4, 4, 1, 4, 4, 4, 1, 4, 4),
                    other=self.fields(4, 1, 4, 1, 4, 4),
                )
        else:
            raise ValueError((k, self.pos))
        result["bounds"] = list(struct.unpack("<iiii", self.take(16)))
        ver = result["subversion"] = self.u()
        if k in (3, 11) and ver > 0:
            result["extraFlag"] = self.u(1)
        result["pictures"] = [self.picture() for _ in range({1: 3, 3: 1, 11: 0}[k])]
        result["end"] = self.pos
        return result

    def page(self, info):
        assert self.pos == info["offset"], (self.pos, info)
        info.update(
            version=self.u(),
            properties=self.fields(4, 1, 4, 1, 2),
            title=self.string(),
            hint=self.string(),
            flags=self.fields(1, 1, 1, 1, 1),
            bounds=self.fields(4, 4, 4, 4),
            options=self.fields(1, 4),
            effects=self.fields(4, 1, 4, 1, 4, 4),
            pictures=[self.picture(), self.picture()],
            first=self.actions(),
            last=self.actions(),
        )
        n = self.u()
        assert n == len(info["directory"])
        info["controls"] = [self.component(rec) for rec in info["directory"]]
        assert self.pos == info["offset"] + info["size"]

    def parse(self):
        sha = digest((self.base / "autorun.exe").read_bytes())
        assert sha == "cc2ecfee399d159fb972f826906ca400df35f39646451ffa73174441a82d7de0"
        info = {
            "path": str(self.path),
            "loader": sha,
            "magic": self.u(),
            "mode": self.u(),
            "revision": self.u(),
        }
        assert info["magic"] == 0x5B9D and info["revision"] == 0
        count = info["prefixCount"] = self.u()
        self.take(4 * count)
        assert self.u() == 0
        info.update(
            version=self.u(),
            title=self.string(),
            expirationFlag=self.u(1),
            date=struct.unpack("<d", self.take(8))[0],
            days=self.u(),
            expirationText=self.string(),
            flags=self.u(1),
            autorun=self.string(),
            icon=self.string(),
            label=self.string(),
            extra=self.string(),
            filename=self.string(),
            first=self.actions(),
            last=self.actions(),
        )
        info["pages"] = [
            {"version": self.u(), "name": self.string(), "offset": self.u(), "size": self.u()}
            for _ in range(self.u())
        ]
        for p in info["pages"]:
            p["directory"] = [[self.u(), self.string(), self.u(1)] for _ in range(self.u())]
        for p in info["pages"]:
            self.page(p)
        assert self.pos == len(self.raw)
        write(ROOT / "source" / (digest(self.raw) + ".csp"), self.raw)
        return info


def main():
    items = {h: Reader(h).parse() for h in sorted(from_ext({".csp"}))}
    store(ROOT / "items.json", items)
    buttons = [
        dict(file=h, control=c["name"], event=k, caption=c.get("caption"), **a)
        for h, row in items.items()
        for p in row["pages"]
        for c in p["controls"]
        for k, events in c["handlers"].items()
        for a in events
    ]
    store(ROOT / "buttons.json", buttons)
    print(Counter((b["event"], "resolved" in b) for b in buttons))
    targets = [int(Path(b["resolved"]).parent.name) for b in buttons if b["event"] == "OnClick"]
    assert sorted(targets) == list(range(1, 59))


if __name__ == "__main__":
    main()
