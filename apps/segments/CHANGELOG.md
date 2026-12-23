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
- Definitions with anything but plain API names in `object`, `relation`, `via` or `field` are refused
- The editor shows a definition it can't read as an error instead of an empty one

## 0.1.0

- Segments with conditions on linked records (count, sum, average, minimum, maximum), on people's own fields and on list membership, combined with ALL and ANY
- Dynamic segments recalculated every 15 minutes and when they change; static segments calculated once
- Members kept in a Twenty list, without putting back people removed by hand
- Translations into the 33 languages Twenty supports
