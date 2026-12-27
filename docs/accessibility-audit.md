# Accessibility + translation audit checklist
TalkBack (Android): every control has a spoken label and role; switches announce on/off; focus order follows reading order; delivery status read with each message;
touch targets >= 48dp; contrast >= 4.5:1 in light and dark; text scales to 200% without clipping; no meaning by colour alone (status also has text); SOS needs confirmation but stays reachable.
Translation: move all strings to resources (res/values-hi, res/values-mr); native-speaker review of status words (Delivered / Stored for later / Failed) and SOS text;
test long Devanagari strings, plurals, numerals; right-to-left support flag already on (supportsRtl) for future Urdu/Arabic.
Prototype already has: switch roles, text-size slider, en/hi/mr for tabs + statuses. Missing: full onboarding/SOS/settings translations, TalkBack run on a real device.
