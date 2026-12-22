#!/usr/bin/env python3
"""The meetings of a window in an iCal file, one JSON object per line.

Usage: ics-events.py <file.ics> <from ISO> <to ISO> [email]
Recurring meetings are expanded, with their exceptions. A cancelled meeting, or occurrence, is left
out; so are all-day events and those marked available. `declined` says the email declined it.
Exit 3 when icalendar or recurring_ical_events is not installed."""

import json
import sys
from datetime import date, datetime, timezone

try:
    import icalendar
    import recurring_ical_events
except ImportError:
    sys.exit(3)

path, start, end = sys.argv[1], sys.argv[2], sys.argv[3]
email = (sys.argv[4] if len(sys.argv) > 4 else "").lower()


def instant(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def utc(dt):
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def attendees(ev):
    found = ev.get("ATTENDEE")
    if found is None:
        return []
    return found if isinstance(found, list) else [found]


with open(path, "rb") as f:
    calendar = icalendar.Calendar.from_ical(f.read())

for ev in recurring_ical_events.of(calendar).between(instant(start), instant(end)):
    if str(ev.get("STATUS", "")).upper() == "CANCELLED" or str(ev.get("TRANSP", "")).upper() == "TRANSPARENT":
        continue
    begin, finish = ev.get("DTSTART"), ev.get("DTEND")
    if begin is None or finish is None or not isinstance(begin.dt, datetime):
        continue
    declined = False
    people = []
    for a in attendees(ev):
        params = getattr(a, "params", {})
        status = str(params.get("PARTSTAT", "")).upper()
        if email and email in str(a).lower():
            declined = status == "DECLINED"
            continue
        if status != "DECLINED":
            people.append(str(params.get("CN", "")) or str(a).replace("mailto:", ""))
    visio = bool(ev.get("X-GOOGLE-CONFERENCE")) or "meet.google.com" in str(ev.get("LOCATION", ""))
    detail = ", ".join(people[:8]) + (" · visio" if visio else "")
    print(json.dumps({
        "at": utc(begin.dt),
        "end": utc(finish.dt),
        "title": str(ev.get("SUMMARY", "")) or "(sans titre)",
        "detail": detail.strip(" ·") or None,
        "declined": declined,
    }, ensure_ascii=False))
