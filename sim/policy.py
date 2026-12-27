"""Relay resource policy: user limits are enforced BEFORE forwarding (Wi-Fi-only, charging-only, battery floor, daily data quota)."""
DAY = 86400


class Policy:
    def __init__(self, enabled=False, wifi_only=True, charging_only=False, min_battery=30, daily_bytes=100 * 2 ** 20, emergency_ok=False):
        self.enabled, self.wifi_only, self.charging_only = enabled, wifi_only, charging_only
        self.min_battery, self.daily_bytes, self.emergency_ok = min_battery, daily_bytes, emergency_ok
        self.used, self.day = 0, None

    def _roll(self, now):
        d = int(now // DAY)
        if d != self.day: self.day, self.used = d, 0

    def allow(self, size, now, wifi, charging, battery, emergency=False):
        """Returns (ok, reason). Disabled relay never forwards, even SOS (consent is not bypassed)."""
        self._roll(now)
        if not self.enabled: return False, "relay-off"
        if self.wifi_only and not wifi: return False, "wifi-only"
        if self.charging_only and not charging: return False, "charging-only"
        if battery < self.min_battery and not (emergency and self.emergency_ok): return False, "battery-low"
        if self.used + size > self.daily_bytes: return False, "quota"
        self.used += size
        return True, "ok"
