# Pre-registration: second forward test of the first-hour finding

Registered 2026-12-11 (this file's commit time is the timestamp). Nothing below is changed after the test window opens.

Claim under test: pump.fun tokens with 50 or more unique traders in their first hour are more likely to still trade a day
later than tokens with 10-49, which are more likely than tokens with fewer than 10.

Held-out tokens: pump.fun launches first seen within 2.5 hours of launch, created from 2026-12-10T06:06:00Z (the end of
the first forward test) to 2026-12-13T12:00:00Z, each followed for a day ("still trading" = at least $50 of volume in
the 6 hours before the 1-day checkpoint, death absorbing, exactly as on the site).

Run after 2026-12-14T12:30:00Z, once every token in the window has its 1-day reading:
    LT_DB=data/longtail.db LT_OUT=/tmp/x.json LT_DUMP=/tmp/dump.json python3 collector/aggregate.py
    python3 analysis/forward_test.py /tmp/dump.json 2026-12-10T06:06:00Z 2026-12-13T12:00:00Z

Predictions, each pass or fail:
1. Order: under 10 < 10-49 < 50+.
2. Gap: the 50+ share is more than ten times the under-10 share.
3. The 95% Wilson intervals of the 50+ and under-10 groups do not overlap.
Whatever the result, it is published on the Method page and in the README with its date.
