#!/usr/bin/env python3
"""
gamepad-profile-monitor

Independent daemon (runs whether or not the Launcher app is open).

Watches for Steam, Kodi and Eglantine. While any of them is running, tells
an already-running AntiMicroX instance (over D-Bus) to switch to Set 2
(blank) so the gamepad passes straight through to their own native
controller support. When none are running, switches back to Set 1
(the navigation mappings the Launcher uses).

The poll loop is level-triggered: every cycle it reads the gamepad's actual
active set (getActiveSetNumber) and corrects any mismatch with the desired
one. This is what keeps controller power-cycles safe: AntiMicroX
initialises every freshly connected gamepad to Set 1 (navigation), so an
edge-triggered monitor would leave the navigation mappings active after a
reconnect while Steam/Kodi/Eglantine was still running - i.e. both the
navigation mappings and the app's native gamepad support active at once.

This does NOT rely on AntiMicroX's "auto profile per window" feature, which
is not supported on Wayland - it uses AntiMicroX's D-Bus API instead
(io.github.antimicrox / InputDevice.setActiveSetNumber).
"""
import logging
import os
import sys
import time

import gi

gi.require_version("Gio", "2.0")
gi.require_version("GLib", "2.0")
from gi.repository import Gio, GLib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import proc_utils

ANTIMICROX_BUS_NAME = "io.github.antimicrox"
ANTIMICROX_IFACE = "io.github.antimicrox.InputDevice"
MAX_DEVICE_PROBE = 5          # how many /InputDevice/N objects to try
DBUS_CALL_TIMEOUT_MS = 2000

SET_NAV = 0     # Set 1 (1-based "Set 1" in the UI) - navigation mappings
SET_BLANK = 1   # Set 2 (1-based "Set 2" in the UI) - blank / pass-through

POLL_INTERVAL_SECONDS = 2

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s gamepad-profile-monitor %(levelname)s: %(message)s",
)
log = logging.getLogger(__name__)


def set_label(set_number):
    if set_number == SET_BLANK:
        return "Set 2 (blank)"
    if set_number == SET_NAV:
        return "Set 1 (navigation)"
    return f"Set {set_number + 1}"


class AntiMicroXController:
    """Thin wrapper around the AntiMicroX D-Bus InputDevice interface."""

    def __init__(self):
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        self.device_index = None

    def _call(self, index, method, args=None):
        return self.bus.call_sync(
            ANTIMICROX_BUS_NAME,
            f"/InputDevice/{index}",
            ANTIMICROX_IFACE,
            method,
            args,
            None,
            Gio.DBusCallFlags.NONE,
            DBUS_CALL_TIMEOUT_MS,
            None,
        )

    def _ensure_device(self):
        """Return the /InputDevice/N index, (re-)discovering it if needed.

        Called on every poll, so a controller that was powered off and back
        on is found again automatically (AntiMicroX unregisters the D-Bus
        object on disconnect and registers a fresh one on reconnect)."""
        if self.device_index is None:
            for index in range(MAX_DEVICE_PROBE):
                try:
                    result = self._call(index, "getSDLName")
                    name = result.unpack()[0]
                    log.info("Found controller at /InputDevice/%d: %s", index, name)
                    self.device_index = index
                    break
                except GLib.Error:
                    continue
        return self.device_index

    def get_active_set(self):
        """The gamepad's current active set number, or None if unreachable."""
        index = self._ensure_device()
        if index is None:
            return None
        try:
            result = self._call(index, "getActiveSetNumber")
            return result.unpack()[0]
        except GLib.Error as e:
            log.warning(
                "D-Bus getActiveSetNumber failed (%s) - will re-discover the device",
                e.message,
            )
            self.device_index = None
            return None

    def set_active_set(self, set_number):
        index = self._ensure_device()
        if index is None:
            log.warning(
                "No AntiMicroX controller found on D-Bus yet "
                "(is antimicrox running and is the gamepad connected?)"
            )
            return False
        try:
            self._call(
                index,
                "setActiveSetNumber",
                GLib.Variant("(i)", (set_number,)),
            )
            return True
        except GLib.Error as e:
            log.warning(
                "D-Bus call to AntiMicroX failed (%s) - will re-discover the device",
                e.message,
            )
            self.device_index = None
            return False


def main():
    log.info(
        "Starting - polling every %ss for Steam/Kodi/Eglantine (level-triggered)",
        POLL_INTERVAL_SECONDS,
    )
    controller = AntiMicroXController()
    device_was_present = False

    while True:
        suspended = proc_utils.scan_status()["pass_through"]
        target_set = SET_BLANK if suspended else SET_NAV

        # Reading the active set doubles as device-presence detection: it
        # (re-)discovers the controller after a power-cycle and reports
        # None whenever the gamepad or AntiMicroX is unreachable.
        actual_set = controller.get_active_set()
        device_present = actual_set is not None

        if device_present and not device_was_present:
            log.info(
                "Controller (re)connected - AntiMicroX is on %s, desired is %s",
                set_label(actual_set), set_label(target_set),
            )
        device_was_present = device_present

        if device_present and actual_set != target_set:
            if controller.set_active_set(target_set):
                log.info(
                    "AntiMicroX corrected %s -> %s (Steam/Kodi/Eglantine %s)",
                    set_label(actual_set), set_label(target_set),
                    "running" if suspended else "not running",
                )
            # On a failed D-Bus call we simply retry on the next cycle.

        time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass