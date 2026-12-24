# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- A payment status change that arrives late or out of order no longer sets a paid registration back to unpaid
- The nightly expiry updates memberships ten at a time, and one that fails no longer stops the rest
- `yarn seed:demo:clean` deletes only the records the script created, by their id. It used to go by name, which would have permanently deleted real records called the same. Demo data added with an older version has to be deleted in Twenty
- A membership whose type can't be read at that moment is tried again, instead of staying without an end date and never expiring
- A record that can't be updated no longer keeps the other records of its payment from following the payment status, and the update is tried again
- The nightly run finishes memberships and paid payments of the last two days that were left behind, and waits when Twenty's limit on requests is reached
- A membership whose type is chosen after it was created gets its end date and amount too. Before, it never expired
- The nightly run also finishes records created in the last two days that were linked to a payment paid earlier
- The nightly run also finishes registrations that were still "not required" when their payment was paid

## 0.2.0

- Membership types and memberships, for people or companies, linked to a payment
- New memberships get their name, period and amount from their type
- A payment's status flows to its registrations, memberships and orders
- Active memberships expire every night once their end date has passed
- Records linked to a payment take over its status right away
- Demo data includes membership types, memberships and, with the Consents app, consents

## 0.1.0

- Data model for events, ticket types, registrations, campaigns, donations, recurring donations, products, orders, order lines and payments, with relations to people and companies
- Table views, record pages and a navigation grouped into Events, Fundraising, Shop and Payments
- Translations into the 33 languages Twenty supports
- Demo data script, `yarn seed:demo`, with a clean command
- Menu folders placed after People and Companies; order lines only appear inside their order
