#!/usr/bin/env python3
"""
Shared helpers for detecting whether Kodi / Steam / Eglantine / Brave
(normal or the YouTube-TV kiosk) are currently running.

Implemented with plain /proc parsing so the only runtime dependency stays
PyGObject (which is already required for GTK4 / D-Bus) - no psutil needed.

Run this file directly to print the current detection state, useful for
verifying everything matches your actual process names before wiring up
the rest of the system:

    python3 proc_utils.py
"""
import os

# Process name candidates (as seen in /proc/<pid>/comm, max 15 chars).
# Extend these if `python3 proc_utils.py` shows your binaries use different names.
STEAM_NAMES = {"steam", "steamwebhelper"}
KODI_NAMES = {"kodi", "kodi.bin", "kodi-standalone"}
BRAVE_NAMES = {"brave", "brave-browser"}
# Switch emulator, launched as an AppImage. The inner binary is "eglantine";
# "eglantine-linux" covers the truncated AppImage runtime name (comm is
# capped at 15 chars: "eglantine-linux-x86_64-pgo.AppImage").
EGLANTINE_NAMES = {"eglantine", "eglantine-linux"}

# Must match the --user-data-dir marker used in youtube-tv.sh, so we can tell
# the YouTube-TV kiosk apart from a normal Brave window (both are process
# name "brave").
YOUTUBE_PROFILE_MARKER = "BraveYouTubeTV"


def _iter_procs():
    """Yield (comm_name, cmdline_list) for every readable process."""
    for pid in os.listdir("/proc"):
        if not pid.isdigit():
            continue
        try:
            with open(f"/proc/{pid}/comm", "r") as f:
                name = f.read().strip()
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            continue

        cmdline = []
        try:
            with open(f"/proc/{pid}/cmdline", "rb") as f:
                raw = f.read()
            if raw:
                cmdline = raw.decode(errors="replace").rstrip("\x00").split("\x00")
        except (FileNotFoundError, ProcessLookupError, PermissionError):
            pass

        yield name.strip().lower(), cmdline


def is_any_running(names):
    for name, _ in _iter_procs():
        if name in names:
            return True
    return False


def pass_through_apps_running():
    """The condition that should suspend (blank) the AntiMicroX profile:
    Steam, Kodi or Eglantine all have native controller support, so the
    gamepad should pass straight through to them."""
    return (
        is_any_running(STEAM_NAMES)
        or is_any_running(KODI_NAMES)
        or is_any_running(EGLANTINE_NAMES)
    )


def youtube_kiosk_running():
    """True if the youtube-tv.sh kiosk instance specifically is running."""
    for name, cmdline in _iter_procs():
        if name in BRAVE_NAMES and any(YOUTUBE_PROFILE_MARKER in arg for arg in cmdline):
            return True
    return False


def brave_normal_running():
    """True if a Brave process is running that is NOT the YouTube-TV kiosk."""
    for name, cmdline in _iter_procs():
        if name in BRAVE_NAMES and not any(YOUTUBE_PROFILE_MARKER in arg for arg in cmdline):
            return True
    return False


def brave_running_any():
    return is_any_running(BRAVE_NAMES)


def any_target_app_running():
    """Used by the launcher to decide whether it should re-present itself."""
    return pass_through_apps_running() or brave_running_any()


def scan_status():
    """Single /proc pass returning every detection result at once.

    The individual helpers above (pass_through_apps_running, brave_running_any,
    etc.) are each a full /proc scan on their own, so calling several of them
    back-to-back (as a naive poll loop would) re-scans /proc repeatedly for
    no reason. Anything that needs more than one of these values in the same
    poll tick (the launcher's periodic UI refresh, the profile monitor)
    should call this instead and read off the dict.
    """
    steam = False
    kodi = False
    youtube = False
    brave = False
    eglantine = False

    for name, cmdline in _iter_procs():
        if name in STEAM_NAMES:
            steam = True
        elif name in KODI_NAMES:
            kodi = True
        elif name in EGLANTINE_NAMES:
            eglantine = True
        elif name in BRAVE_NAMES:
            if any(YOUTUBE_PROFILE_MARKER in arg for arg in cmdline):
                youtube = True
            else:
                brave = True

    return {
        "kodi": kodi,
        "steam": steam,
        "youtube": youtube,
        "brave": brave,
        "eglantine": eglantine,
        # Apps whose native controller support means the gamepad should
        # pass straight through to them (AntiMicroX gets blanked).
        "pass_through": steam or kodi or eglantine,
        "any_target": steam or kodi or youtube or brave or eglantine,
    }


if __name__ == "__main__":
    print("Steam running       :", is_any_running(STEAM_NAMES))
    print("Kodi running         :", is_any_running(KODI_NAMES))
    print("Eglantine running    :", is_any_running(EGLANTINE_NAMES))
    print("Brave (any) running   :", brave_running_any())
    print("  - YouTube-TV kiosk  :", youtube_kiosk_running())
    print("  - normal Brave      :", brave_normal_running())
    print()
    print("pass_through_apps_running() [suspends AntiMicroX] :", pass_through_apps_running())
    print("any_target_app_running() [keeps launcher hidden] :", any_target_app_running())
    print()
    print("scan_status() [single-pass, used by the hot poll loops]:")
    print(" ", scan_status())
