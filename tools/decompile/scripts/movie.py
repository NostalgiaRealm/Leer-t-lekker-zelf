"""Static SWF reader for the tags actually observed. Offsets are SWF logical byte positions."""

import hashlib
import lzma
import math
import re
import struct
import zlib
from collections import Counter

from probe import WORK


def digest(b):
    return hashlib.sha256(b).hexdigest()


OPCODE = {
    int(n, 16): op
    for op, n in re.findall(
        r"([A-Za-z0-9]+) = 0x([0-9A-Fa-f]+)", (WORK / "ruffle/swf/src/avm1/opcode.rs").read_text()
    )
}
TAGS = {
    0: "End",
    1: "ShowFrame",
    2: "DefineShape",
    6: "DefineBits",
    7: "DefineButton",
    8: "JPEGTables",
    9: "SetBackgroundColor",
    10: "DefineFont",
    11: "DefineText",
    12: "DoAction",
    14: "DefineSound",
    15: "StartSound",
    18: "SoundStreamHead",
    19: "SoundStreamBlock",
    20: "DefineBitsLossless",
    21: "DefineBitsJPEG2",
    22: "DefineShape2",
    24: "Protect",
    26: "PlaceObject2",
    28: "RemoveObject2",
    32: "DefineShape3",
    33: "DefineText2",
    34: "DefineButton2",
    35: "DefineBitsJPEG3",
    36: "DefineBitsLossless2",
    37: "DefineEditText",
    39: "DefineSprite",
    43: "FrameLabel",
    45: "SoundStreamHead2",
    46: "DefineMorphShape",
    48: "DefineFont2",
    56: "ExportAssets",
    59: "DoInitAction",
    60: "DefineVideoStream",
    82: "DoABC",
}
EVENTS = [
    "load",
    "enterFrame",
    "unload",
    "mouseMove",
    "mouseDown",
    "mouseUp",
    "keyDown",
    "keyUp",
    "data",
    "initialize",
    "press",
    "release",
    "releaseOutside",
    "rollOver",
    "rollOut",
    "dragOver",
    "dragOut",
    "keyPress",
    "construct",
]
BUTTON = [
    "idleToOverUp",
    "overUpToIdle",
    "overUpToOverDown",
    "overDownToOverUp",
    "overDownToOutDown",
    "outDownToOverDown",
    "outDownToIdle",
    "idleToOverDown",
    "overDownToIdle",
]


def flags(n, names):
    return [name for i, name in enumerate(names) if n & (1 << i)]


class Stream:
    def __init__(self, data, start, end):
        self.data, self.pos, self.end, self.bit = data, start, end, 0
        if not (0 <= start <= end <= len(data)):
            raise ValueError("bad bounds")

    def bytes(self, n):
        if self.bit or self.pos + n > self.end or n < 0:
            raise ValueError("truncated/unaligned stream")
        self.pos += n
        return self.data[self.pos - n : self.pos]

    def u(self, n=1):
        return int.from_bytes(self.bytes(n), "little")

    def string(self):
        z = self.data.index(0, self.pos, self.end)
        return self.bytes(z - self.pos + 1)[:-1].decode("utf-8", "replace")

    def bits(self, n, signed=False):
        a = self.pos * 8 + self.bit
        if a + n > self.end * 8:
            raise ValueError("truncated bits")
        self.pos, self.bit = divmod(a + n, 8)
        x = int.from_bytes(self.data[a // 8 : self.pos + bool(self.bit)], "big") >> (
            (-self.bit) % 8
        ) & ((1 << n) - 1)
        return x - (1 << n) if signed and n and x & (1 << (n - 1)) else x

    def align(self):
        if self.bit:
            self.pos += 1
            self.bit = 0

    def values(self, count, lengthbits):
        n = self.bits(lengthbits)
        return [self.bits(n, True) for _ in range(count)]

    def rect(self):
        r = self.values(4, 5)
        self.align()
        return r

    def matrix(self):
        a, d = self.values(2, 5) if self.bits(1) else [65536, 65536]
        b, c = self.values(2, 5) if self.bits(1) else [0, 0]
        x, y = self.values(2, 5)
        self.align()
        return [a / 65536, b / 65536, c / 65536, d / 65536, x, y]

    def color(self):
        add, mul, n = self.bits(1), self.bits(1), self.bits(4)
        r = [
            [self.bits(n, True) for _ in range(4)] if bit else default
            for bit, default in ((mul, [256] * 4), (add, [0] * 4))
        ]
        self.align()
        return r

    def push(self):
        k = self.u()
        if k == 0:
            return self.string()
        if k == 1:
            x = struct.unpack("<f", self.bytes(4))[0]
        elif k == 2:
            return None
        elif k == 3:
            return {"undefined": True}
        elif k == 4:
            return {"register": self.u()}
        elif k == 5:
            return bool(self.u())
        elif k == 6:
            v = self.bytes(8)
            x = struct.unpack("<d", v[4:] + v[:4])[0]
        elif k == 7:
            return int.from_bytes(self.bytes(4), "little", signed=True)
        elif k in (8, 9):
            return {"constant": self.u(k - 7)}
        else:
            raise ValueError(f"push type {k}")
        return x if math.isfinite(x) else {"float": str(x)}


def actions(r, level=0):
    """Nested bytecode, including function body ranges excluded from action header sizes."""
    assert level < 64
    result = []
    while r.pos < r.end:
        start = r.pos
        op = r.u()
        sz = r.u(2) if op >= 128 else 0
        a = {"offset": start, "opcode": op, "op": OPCODE[op]}
        end = r.pos + sz
        v = Stream(r.data, r.pos, end)
        if op == 0x88:
            a["strings"] = [v.string() for _ in range(v.u(2))]
        elif op == 0x96:
            a["args"] = []
            while v.pos < v.end:
                a["args"].append(v.push())
        elif op in (0x99, 0x9D):
            a["target"] = end + int.from_bytes(v.bytes(2), "little", signed=True)
        elif op == 0x81:
            a["zeroBasedFrame"] = v.u(2)
        elif op == 0x83:
            a.update(url=v.string(), targetPath=v.string())
        elif op == 0x87:
            a["register"] = v.u()
        elif op == 0x8A:
            a.update(zeroBasedFrame=v.u(2), skip=v.u())
        elif op == 0x8D:
            a["skip"] = v.u()
        elif op in (0x8B, 0x8C):
            a["name"] = v.string()
        elif op in (0x9B, 0x8E, 0x94):
            if op != 0x94:
                a["name"] = v.string()
                count = v.u(2)
                if op == 0x8E:
                    a.update(registers=v.u(), flags=v.u(2))
                a["args"] = [
                    v.string() if op == 0x9B else [v.u(), v.string()] for _ in range(count)
                ]
            n = v.u(2)
            a["body"] = actions(Stream(r.data, end, end + n), level + 1)
            end += n
        elif op in (0x9A, 0x9F):
            a["flags"] = v.u()
            if op == 0x9F and a["flags"] & 2:
                a["sceneBias"] = v.u(2)
        assert v.pos == v.end and end <= r.end, (start, op, v.pos, v.end)
        r.pos = end
        a["end"] = end
        result.append(a)
    return result


def walk_actions(rows):
    for a in rows:
        yield a
        if "body" in a:
            yield from walk_actions(a["body"])


def shape(r, tag):
    """Read style tables and shape edges including all bitmap references."""
    extended = tag != 2
    rgba = tag == 32
    desc = {"bounds": r.rect(), "styles": []}

    def count():
        n = r.u()
        return r.u(2) if n == 255 and extended else n

    def styles():
        s = {"offset": r.pos, "fills": [], "lines": []}
        for _ in range(count()):
            f = {"kind": r.u()}
            k = f["kind"]
            if k == 0:
                f["rgb"] = r.bytes(3 + rgba).hex()
            elif k in (0x10, 0x12):
                f["matrix"] = r.matrix()
                f["stops"] = [[r.u(), r.bytes(3 + rgba).hex()] for _ in range(r.u())]
            elif 0x40 <= k <= 0x43:
                f.update(bitmap=r.u(2), matrix=r.matrix())
            else:
                raise ValueError("shape fill " + str(k))
            s["fills"].append(f)
        for _ in range(count()):
            s["lines"].append([r.u(2), r.bytes(3 + rgba).hex()])
        desc["styles"].append(s)
        return r.bits(4), r.bits(4)

    fills, lines = styles()
    ops = []
    while True:
        if not r.bits(1):
            flags = r.bits(5)
            if not flags:
                break
            op = {"flags": flags}
            if flags & 1:
                op["move"] = r.values(2, 5)
            if flags & 2:
                op["fill0"] = r.bits(fills)
            if flags & 4:
                op["fill1"] = r.bits(fills)
            if flags & 8:
                op["line"] = r.bits(lines)
            if flags & 16:
                r.align()
                fills, lines = styles()
            ops.append(op)
        else:
            straight = r.bits(1)
            b = r.bits(4) + 2
            if not straight:
                ops.append([r.bits(b, True) for _ in range(4)])
            elif r.bits(1):
                ops.append([r.bits(b, True), r.bits(b, True)])
            elif r.bits(1):
                ops.append([0, r.bits(b, True)])
            else:
                ops.append([r.bits(b, True), 0])
    r.align()
    desc["edges"] = ops
    return desc


def unpack(data):
    magic = data[:3]
    n = int.from_bytes(data[4:8], "little")
    if len(data) < 14 or not 14 <= n <= 64 * 1024 * 1024:
        raise ValueError("declared length outside limit")
    if magic == b"FWS":
        if n > len(data):
            raise ValueError("truncated FWS")
        return data[:n], data[:n]
    if magic == b"CWS":
        d = zlib.decompressobj()
        body = d.decompress(data[8:], n - 7)
        if not d.eof or len(body) != n - 8:
            raise ValueError("CWS size mismatch")
        return data[: len(data) - len(d.unused_data)], b"FWS" + data[3:8] + body
    if magic == b"ZWS":
        size = int.from_bytes(data[8:12], "little")
        if size + 17 > len(data):
            raise ValueError("truncated ZWS")
        d = lzma.LZMADecompressor(lzma.FORMAT_ALONE, memlimit=64 * 1024 * 1024)
        body = d.decompress(
            data[12:17] + (n - 8).to_bytes(8, "little") + data[17 : 17 + size], n - 7
        )
        if len(body) != n - 8:
            raise ValueError("ZWS size mismatch")
        return data[: size + 17], b"FWS" + data[3:8] + body
    raise ValueError("invalid signature")


class Movie:
    def __init__(self, data):
        self.raw, self.data = unpack(data)
        r = Stream(self.data, 8, len(self.data))
        self.version = self.data[3]
        self.counts = Counter()
        self.blocks = {}
        self.symbols = {}
        self.frame_counts = {}
        self.header = {
            "version": self.version,
            "signature": self.raw[:3].decode(),
            "bytes": len(self.raw),
            "logicalBytes": len(self.data),
            "sha256": digest(self.raw),
            "logicalSha256": digest(self.data),
            "stage": r.rect(),
            "fps": r.u(2) / 256,
            "frames": r.u(2),
        }
        if not self.header["fps"] or not self.header["frames"]:
            raise ValueError("invalid movie header")
        self.tags = self.timeline(r, 0, self.header["frames"])
        self.header.update(
            tags=self.counts,
            symbols=self.symbols,
            framesByTimeline=self.frame_counts,
            actionBlocks=len(self.blocks),
        )

    def block(self, start, end, origin):
        data = self.data[start:end]
        assert start not in self.blocks and data
        code = actions(Stream(self.data, start, end))
        self.blocks[start] = {
            "offset": start,
            "end": end,
            "origin": origin,
            "sha256": digest(data),
            "actions": code,
        }
        return start

    def timeline(self, r, id, frames):
        tags = []
        frame = 1
        while r.pos < r.end:
            start = r.pos
            v = r.u(2)
            k = v >> 6
            n = v & 63
            if n == 63:
                n = r.u(4)
            end = r.pos + n
            if end > r.end or k not in TAGS:
                raise ValueError(f"bad tag {k} at {start}")
            t = {
                "offset": start,
                "body": r.pos,
                "length": n,
                "code": k,
                "name": TAGS[k],
                "timeline": id,
                "frame": frame,
            }
            self.counts[TAGS[k]] += 1
            q = Stream(r.data, r.pos, end)
            origin = {"timeline": id, "frame": frame, "tag": start, "kind": TAGS[k]}
            if TAGS[k].startswith("Define"):
                s = t["character"] = q.u(2)
                assert s not in self.symbols
                self.symbols[s] = [TAGS[k], start]
            if k == 0:
                if end != r.end or n or frame - 1 != frames:
                    raise ValueError("End/frame count mismatch")
                self.frame_counts[id] = frames
            elif k == 1:
                frame += 1
            elif k == 9:
                t["color"] = q.bytes(3).hex()
            elif k == 12:
                t["actions"] = self.block(q.pos, end, origin)
                q.pos = end
            elif k == 26:
                f = t["flags"] = q.u()
                t["move"] = bool(f & 1)
                t["depth"] = q.u(2)
                if f & 2:
                    t["character"] = q.u(2)
                if f & 4:
                    t["matrix"] = q.matrix()
                if f & 8:
                    t["colorTransform"] = q.color()
                if f & 16:
                    t["ratio"] = q.u(2)
                if f & 32:
                    t["instance"] = q.string()
                if f & 64:
                    t["clipDepth"] = q.u(2)
                if f & 128:
                    width = 4 if self.version >= 6 else 2
                    t["reserved"] = q.u(2)
                    t["allEvents"] = q.u(width)
                    t["events"] = []
                    while (mask := q.u(width)) != 0:
                        size = q.u(4)
                        stop = q.pos + size
                        ev = {"mask": mask, "events": flags(mask, EVENTS)}
                        if mask & (1 << 17):
                            ev["key"] = q.u()
                        ev["actions"] = self.block(
                            q.pos,
                            stop,
                            {**origin, **ev, "depth": t["depth"], "character": t.get("character")},
                        )
                        q.pos = stop
                        t["events"].append(ev)
            elif k == 28:
                t["depth"] = q.u(2)
            elif k == 39:
                t["frames"] = q.u(2)
                t["tags"] = self.timeline(q, s, t["frames"])
            elif k == 43:
                t["label"] = q.string()
                if q.pos < end:
                    t["namedAnchor"] = q.u()
            elif k == 56:
                t["exports"] = [[q.u(2), q.string()] for _ in range(q.u(2))]
            elif k == 34:
                t["trackAsMenu"] = bool(q.u() & 1)
                p = q.pos
                delta = q.u(2)
                t["records"] = []
                t["conditions"] = []
                while (f := q.u()) != 0:
                    assert f <= 15
                    t["records"].append(
                        {
                            "states": flags(f, ["up", "over", "down", "hit"]),
                            "character": q.u(2),
                            "depth": q.u(2),
                            "matrix": q.matrix(),
                            "colorTransform": q.color(),
                        }
                    )
                if delta:
                    assert p + delta == q.pos
                    while q.pos < end:
                        p = q.pos
                        sz = q.u(2)
                        stop = p + sz if sz else end
                        mask = q.u(2)
                        ev = {"mask": mask, "transitions": flags(mask, BUTTON), "key": mask >> 9}
                        ev["actions"] = self.block(q.pos, stop, {**origin, **ev, "character": s})
                        q.pos = stop
                        t["conditions"].append(ev)
            elif k in (2, 22, 32):
                t["shape"] = shape(q, k)
            elif k in (20, 36):
                t.update(bitmapFormat=q.u(), width=q.u(2), height=q.u(2))
                if t["bitmapFormat"] == 3:
                    t["colors"] = q.u() + 1
                t["compression"] = "zlib"
            elif k == 35:
                t["jpegBytes"] = q.u(4)
            elif k in (6, 8, 24, 37, 48, 60):
                pass
            else:
                raise ValueError(f"unhandled tag {k}")
            if q.pos < end and k in (6, 8, 20, 24, 35, 36, 37, 48, 60):
                t["remaining"] = [q.pos, end, digest(q.bytes(end - q.pos))]
            if q.pos != end:
                raise ValueError(f"tag {k} trailing {end - q.pos}")
            tags.append(t)
            r.pos = end
            if not k:
                return tags
        raise ValueError("missing End tag")
