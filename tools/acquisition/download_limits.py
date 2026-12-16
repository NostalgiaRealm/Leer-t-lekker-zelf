"""One persistent acquisition queue per provider. No network activity on import."""

import argparse
import errno
import fcntl
import json
import math
import os
import re
import sys
import tempfile
import time
from contextlib import contextmanager, nullcontext
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urljoin, urlsplit

import requests

# All hosts for a provider share the same lock, rate history and suspension.
HOSTS = {
    "myabandonware.com": ("myabandonware.com",),
    "archive.org": ("archive.org",),
    "mega.nz": ("mega.nz", "mega.co.nz", "mega.io"),
    "abandonsocios.org": ("abandonsocios.org",),
    "github.com": ("github.com", "githubusercontent.com", "githubassets.com"),
    "gitlab.com": ("gitlab.com",),
}
CHECK_PAGES = {
    "myabandonware.com": "https://www.myabandonware.com/",
    "gitlab.com": "https://gitlab.com/explore/projects",
    "mega.nz": "https://mega.io/",
    "abandonsocios.org": "https://www.abandonsocios.org/",
}
GAP, FILE_GAP, HOUR, FILE_LIMIT = 10, 60, 3600, 10
RETRY_DELAY, SUSPEND_FOR = 60, 24 * HOUR


class Suspended(RuntimeError):
    """Stop processing this provider, including across worker restarts."""


class Blocked(RuntimeError):
    """Provider-specific block detected while consuming a response."""

    def __init__(self, reason, retry_after=None):
        super().__init__(reason)
        self.retry_after = retry_after


class Transient(RuntimeError):
    """The provider returned a retryable error in the response body."""


def utc(timestamp):
    return datetime.fromtimestamp(timestamp, UTC).isoformat(timespec="seconds")


def delay(value, now):
    if value is None:
        return 0
    try:
        seconds = float(value)
        if math.isfinite(seconds):
            return max(0, seconds)
    except (TypeError, ValueError):
        try:
            return max(0, parsedate_to_datetime(str(value)).timestamp() - now)
        except (OverflowError, OSError, TypeError, ValueError):
            pass
    return 0


def canonical(host):
    host = host.lower().rstrip(".")
    for key, domains in HOSTS.items():
        if any(host == d or host.endswith("." + d) for d in domains):
            return key
    raise ValueError("Unrecognized acquisition host. Check the provider mapping.")


def refused(error):
    # requests/urllib3 often wrap the socket exception in MaxRetryError.
    seen, pending = set(), [error]
    while pending:
        exc = pending.pop()
        if not isinstance(exc, BaseException) or id(exc) in seen:
            continue
        seen.add(id(exc))
        if (
            getattr(exc, "errno", None) == errno.ECONNREFUSED
            or "connection refused" in str(exc).lower()
        ):
            return True
        pending.extend(
            (exc.__cause__, exc.__context__, getattr(exc, "reason", None), *exc.args)
        )
    return False


def block_page(response):
    kind = response.headers.get("Content-Type", "").lower()
    if "html" not in kind and not kind.startswith("text/plain"):
        return False
    # Avoid consuming huge, plain-text source files before the streaming callback.
    length = response.headers.get("Content-Length", "")
    if (
        kind.startswith("text/plain")
        and length.isdecimal()
        and int(length) > 1024 * 1024
    ):
        return False
    # Ignore ordinary pages containing a login form with a reCAPTCHA widget.
    text = " ".join(response.content[:131072].decode("utf-8", "ignore").lower().split())
    return bool(
        re.search(
            r"(?:<title[^>]*>|<h1[^>]*>)\s*(?:access denied|forbidden|just a moment|"
            r"attention required|captcha|too many requests|security check|request blocked)"
            r"|(?:your ip (?:address )?(?:(?:has been|is) )?|you have been |you are )(?:temporarily )?(?:blocked|banned)"
            r"|verify (?:that )?you(?:'re| are) (?:a )?human|(?:solve|complete) (?:the |a )?captcha"
            r"|^(?:access denied|too many requests|captcha required|request blocked)"
            r"|/cdn-cgi/challenge-platform/",
            text,
        )
    )


class Provider:
    def __init__(self, name, *, clock=time):
        self.name = canonical(name)
        self.clock = clock
        root = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state")
        if not root.is_absolute():
            raise ValueError(
                "XDG_STATE_HOME must be absolute for shared download limits"
            )
        self.directory = root / "game-ports/acquisition"
        self.path = self.directory / (self.name + ".json")

    @contextmanager
    def _locked(self):
        self.directory.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Lock a stable inode, never the state file that is atomically replaced.
        with self.path.with_suffix(".lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            if self.path.exists():
                state = json.loads(self.path.read_bytes())
                if (
                    state.get("provider") != self.name
                    or state.get("version") != 1
                    or not isinstance(state.get("files"), list)
                ):
                    raise RuntimeError(
                        f"Invalid download state for {self.name}. Review it before use."
                    )
            else:
                state = {"provider": self.name, "version": 1, "files": []}
            if "retry_pending" in state and "suspension" not in state:
                # The worker died or was interrupted during a retry. Never let a
                # new process mint another attempt or advance to the next item.
                self._stop(state, "interrupted retry", state["retry_pending"])
            yield state

    def _save(self, state):
        with tempfile.NamedTemporaryFile(
            dir=self.directory, delete=False, mode="w"
        ) as f:
            path = Path(f.name)
            try:
                json.dump(state, f, indent=2, allow_nan=False)
                f.write("\n")
                f.flush()
                os.fsync(f.fileno())
                path.replace(self.path)
            finally:
                path.unlink(missing_ok=True)

    def _stop(self, state, reason, deadline=0, *, observed=None, pending=None):
        now = self.clock.time() if observed is None else observed
        old = state.get("suspension", {})
        state["suspension"] = {
            "since": now,
            "reason": reason,
            "recheck_after": max(
                now + SUSPEND_FOR, deadline, old.get("recheck_after", 0)
            ),
            "pending": pending
            or old.get("pending")
            or "current item and remaining provider queue",
        }
        state.pop("retry_pending", None)
        self._save(state)

    def suspend(self, reason, *, observed=None, pending=None):
        """Record a confirmed external observation without making a request."""
        with self._locked() as state:
            self._stop(state, reason, observed=observed, pending=pending)

    def _report(self, state):
        stop = state["suspension"]
        return (
            f"{self.name} suspended at {utc(stop['since'])} ({stop['reason']}). "
            f"Pending: {stop['pending']}. Earliest manual check: {utc(stop['recheck_after'])}. "
            "No automatic restart."
        )

    def ensure_available(self):
        with self._locked() as state:
            if "suspension" in state:
                raise Suspended(self._report(state))

    def _reserve(self, state, file):
        # Keep the lock across waits, redirects, retries AND consumption of a
        # streaming response. Only the provider being accessed is serialized.
        while True:
            now = self.clock.time()
            times = state["files"] = [t for t in state["files"] if t > now - HOUR]
            ready = max(state.get("last", -GAP) + GAP, state.get("wait_until", 0))
            if file and times:
                ready = max(ready, times[-1] + FILE_GAP)
                if len(times) >= FILE_LIMIT:
                    ready = max(ready, times[-FILE_LIMIT] + HOUR)
            if ready <= now:
                break
            self.clock.sleep(ready - now)
        state["last"] = now
        if file:
            times.append(now)
        state.pop("wait_until", None)
        self._save(state)

    def request(
        self, method, url, *, file=False, consume=None, session=None, **options
    ):
        with self._locked() as state:
            if "suspension" in state:
                raise Suspended(self._report(state))
            return self._run(state, method, url, file, consume, session, options)

    def _run(self, state, method, url, file, consume, session, options, *, check=False):
        method = method.upper()
        follow = options.pop("allow_redirects", True)
        headers = options.pop("headers", {})
        options.setdefault("timeout", (15, 60))
        options["allow_redirects"] = False
        options["stream"] = True
        attempts = 0
        redirects = 0
        with requests.Session() if session is None else nullcontext(session) as client:
            while True:
                parsed = urlsplit(url)
                if (
                    parsed.scheme != "https"
                    or parsed.username is not None
                    or canonical(parsed.hostname or "") != self.name
                ):
                    raise ValueError("Unexpected provider or unsafe redirect")
                adapter = client.get_adapter(url)
                if adapter.max_retries.total != 0:
                    raise ValueError("Client retries must be disabled")
                h = dict(headers() if callable(headers) else headers)
                if method == "HEAD" or any(k.lower() == "range" for k in h):
                    file = True
                    if self.name == "myabandonware.com":
                        raise ValueError("My Abandonware file probes are disabled")
                self._reserve(state, file)
                deadline = 0
                try:
                    with client.request(method, url, headers=h, **options) as response:
                        code = response.status_code
                        now = self.clock.time()
                        wait = max(
                            delay(response.headers.get(k), now)
                            for k in ("Retry-After", "X-Mega-Time-Left")
                        )
                        if wait:
                            deadline = now + wait
                            state["wait_until"] = max(
                                deadline, state.get("wait_until", 0)
                            )
                            self._save(state)
                        if (
                            code in (401, 403, 429, 509)
                            or response.headers.get("cf-mitigated") == "challenge"
                        ):
                            raise Blocked(f"HTTP {code} or access challenge")
                        if block_page(response):
                            raise Blocked("block notice or CAPTCHA")
                        if code == 408 or 500 <= code < 600:
                            raise Transient(f"HTTP {code}")
                        if follow and response.is_redirect:
                            if method not in ("GET", "HEAD") or redirects >= 5:
                                raise Blocked("unexpected redirect or redirect loop")
                            url = urljoin(response.url, response.headers["Location"])
                            options.pop("params", None)
                            redirects += 1
                            continue
                        if check and code != 200:
                            raise Blocked(f"manual check returned HTTP {code}")
                        if consume is None:
                            _ = response.content
                            result = response
                        else:
                            result = consume(response)
                except Blocked as exc:
                    deadline = max(
                        deadline,
                        self.clock.time() + delay(exc.retry_after, self.clock.time()),
                    )
                    self._stop(state, str(exc), deadline)
                    raise Suspended(self._report(state)) from None
                except (
                    Transient,
                    requests.ConnectionError,
                    requests.Timeout,
                    requests.exceptions.ChunkedEncodingError,
                    ConnectionError,
                    TimeoutError,
                ) as exc:
                    reason = (
                        "connection refused"
                        if refused(exc)
                        else (
                            str(exc)
                            if isinstance(exc, Transient)
                            else type(exc).__name__
                        )
                    )
                    if check or attempts or reason == "connection refused":
                        self._stop(state, reason, deadline)
                        raise Suspended(self._report(state)) from None
                    attempts += 1
                    state["retry_pending"] = state["wait_until"] = max(
                        self.clock.time() + RETRY_DELAY, deadline
                    )
                    self._save(state)
                    continue
                except Exception:
                    if attempts or check:
                        self._stop(state, "retry or manual check failed", deadline)
                        raise Suspended(self._report(state)) from None
                    raise
                if attempts:
                    if not (200 <= code < 300 or code in (404, 410)):
                        self._stop(state, f"retry returned HTTP {code}", deadline)
                        raise Suspended(self._report(state))
                    state.pop("retry_pending", None)
                    self._save(state)
                return result

    def manual_check(self):
        """One interactive request after the deadline. No automatic clearing."""
        if not sys.stdin.isatty():
            raise SystemExit("A manual check requires an interactive terminal.")
        with self._locked() as state:
            if "suspension" not in state:
                raise SystemExit("No suspension to review.")
            if self.clock.time() < state["suspension"]["recheck_after"]:
                raise Suspended(self._report(state))
            if (
                input(f"Access permitted? Type {self.name} for one check: ").strip()
                != self.name
            ):
                raise SystemExit("Cancelled. No request made.")
            # Keep the suspension in place through interruption or a failed check.
            self._stop(state, "manual check incomplete")
            url = CHECK_PAGES.get(self.name, f"https://{self.name}/")
            response = self._run(
                state,
                "GET",
                url,
                False,
                None,
                None,
                {"allow_redirects": False},
                check=True,
            )
            title = re.search(
                rb"(?is)<title[^>]*>(.*?)</title>", response.content[:131072]
            )
            if not title or not title.group(1).strip():
                self._stop(state, "manual check returned no recognizable page")
                raise Suspended(self._report(state))
            print(
                "HTTP 200, page title",
                ascii(title.group(1).decode(errors="replace")[:160]),
            )
            if (
                input("Type resume only if this is the expected normal page: ").strip()
                != "resume"
            ):
                raise Suspended(self._report(state))
            del state["suspension"]
            self._save(state)
            print("Suspension lifted. No transfers started.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("status", "recheck"))
    parser.add_argument("provider", choices=sorted(HOSTS))
    args = parser.parse_args()
    provider = Provider(args.provider)
    try:
        if args.action == "status":
            provider.ensure_available()
            print(provider.name, "has no recorded suspension.")
        else:
            provider.manual_check()
    except Suspended as error:
        raise SystemExit(str(error)) from None


if __name__ == "__main__":
    main()
