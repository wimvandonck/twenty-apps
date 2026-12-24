# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- Linked records one step further, such as the opportunities of a person's company
- An editor on the segment page to build conditions, with a live count and example names
- Lists that require an email type in the Consents app only get members who gave that consent
- Two dynamic segments can fill the same list: someone who leaves one stays while they match the other
- Giving a dynamic segment another list fills the new list; members on the old list stay
- One person who can't be added or removed no longer stops the calculation, and is tried again next time
- Every 15 minutes the segments calculated longest ago go first, and one failing segment no longer holds up the others
- `@today` is the date in Belgium, and a shift in months stays in the month it lands in (31 March minus one month is 28 February)
- A value written as text, such as "50", is read as a number
- A number with a decimal comma ("12,5") is read as that number instead of as a date, and a value that is neither a number nor a date is refused
- Large segments no longer stop halfway at Twenty's limit on requests: people are added per 60, the calculation waits for the limit to pass, and what doesn't fit in one run follows in the next
- A static segment, or a segment that was given another list, is only finished once everyone is on the list. Before, a run that was cut off could leave people out for good
- Someone who leaves a segment is taken off the list. The app asked Twenty to destroy the list membership, which its role doesn't allow
- Definitions with anything but plain API names in `object`, `relation`, `via` or `field` are refused
- The editor shows a definition it can't read as an error instead of an empty one
- A segment whose list was changed during an outage of Twenty fills the new list at the next run. Before, people who already matched were left out of the new list for good
- A change to a segment that meets an outage is tried again
- "On or before" and "after" a day count the whole day in fields with a time. Conditions on a person's own field follow after choosing the value again
- A withdrawal counts over a second, granted consent of the same person
- People in the trash no longer count through the donations or list memberships they left behind
- The editor offers every list, not only the first 200
- A percent sign, underscore or backslash in a text condition is taken as itself, and an own number field accepts a decimal comma
- A condition on an own number field with something that is not a number can't be saved, and a condition with an empty filter is refused instead of matching everyone

## 0.1.0

- Segments with conditions on linked records (count, sum, average, minimum, maximum), on people's own fields and on list membership, combined with ALL and ANY
- Dynamic segments recalculated every 15 minutes and when they change; static segments calculated once
- Members kept in a Twenty list, without putting back people removed by hand
- Translations into the 33 languages Twenty supports
