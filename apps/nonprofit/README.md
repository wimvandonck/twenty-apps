# Nonprofit

A Twenty app with the data model non-profits need for event registrations, donations and a small shop. Each registration, donation and order is a record of its own, so it carries its own status, amount, preferences and payment instead of being a plain link between a person and an event or product.

Forms come from the Form Builder app; payment providers come later and build on these objects.

# Objects

| Object | API name | What one record is |
| --- | --- | --- |
| Event | `organizedEvent` | An event people can register for, free or paid |
| Ticket type | `ticketType` | A price tier of an event, such as member or early bird |
| Registration | `registration` | One attendee registered for an event |
| Campaign | `campaign` | A fundraising campaign or purpose donations go to |
| Donation | `donation` | One gift: one-off, or one collection of a recurring donation |
| Recurring donation | `recurringDonation` | An agreement to give a fixed amount at a fixed interval |
| Product | `product` | Something the organisation sells |
| Order | `order` | A purchase of one or more products |
| Order line | `orderLine` | One product in an order, with quantity and price at the time of ordering |
| Membership type | `membershipType` | A kind of membership with its fee and duration, such as individual or family |
| Membership | `membership` | One person or organization being a member for a period |
| Payment | `payment` | A payment for registrations, a donation, an order or a membership |

`event` is a reserved name in Twenty, so the event object is called `organizedEvent` in the API. Its label is still "Event".

# Relations

- An event has ticket types and registrations. Deleting an event deletes both.
- A registration links to its attendee (a person), optionally the person who booked it, a company, a ticket type and a payment. One payment can cover several registrations, for example when one person books for a group.
- A donation links to a donor (a person) or a company, and optionally a campaign, a recurring donation and a payment. Every collection of a recurring donation is its own donation, so totals and tax certificates always come from donations.
- An order links to a customer (a person) or a company and a payment, and has order lines. Each order line links to a product and keeps the unit price at the time of ordering.
- A membership links to its member (a person) or a company, a membership type and a payment.
- A payment links to the person who paid.

On people and companies, the matching lists appear: registrations, booked registrations, donations, recurring donations, orders, memberships and payments.

# Automation

- **A new membership** gets a name (member and type), today as start date, an end date from its type and the type's price as amount, for whatever was left empty. One year ends the day before the same date a year later, a calendar year on 31 December, one month the day before the same date a month later, and a lifetime membership never. Choosing the type later fills what is still empty at that moment; what is filled in, stays.
- **When a payment's status changes**, its registrations get the same payment status (unpaid, paid or refunded). Paid makes pending memberships active and open orders paid; refunded cancels its memberships and refunds its orders. Records already moved on, such as a shipped order, are left alone. The app reads the payment's status at that moment, so a change that arrives late or out of order can't set a paid registration back to unpaid.
- **A registration, membership or order linked to a payment** takes over that payment's status at once: unpaid while it is open, paid once it is paid.
- **Every night**, active memberships whose end date has passed become expired. A membership that can't be updated doesn't stop the others; it is counted as failed in the function's result and tried again the next night. The same run first finishes what the last two days' changes left behind: memberships of a type still without a name or start date get their dates, counted from the day they were created, and registrations, memberships and orders that don't show yet that their payment was paid. An end date you emptied yourself stays empty.
- **When Twenty can't be read or written for a moment**, these automations ask to be run again, a few times within seconds. What still fails is finished at night, except a refund: when Twenty was down at the moment of a refund, check its registrations, memberships and orders yourself.

# Optional by design

Organisations differ, so nearly everything is optional. Leave ticket types out for events with one price, leave capacity empty for unlimited events, and ignore company, campaign or tax-deductible fields where they don't apply.

- **Event price** is the default price per attendee; empty means free. Ticket types override it.
- **Payment status** on a registration is a copy of its payment's status. Twenty can't filter records on a field of a related record, so the copy makes "unpaid registrations" a simple filter. The app keeps it in sync.
- **Answers** on a registration is a JSON field for questions specific to one event. Recurring questions have their own fields: dietary requirements, accessibility needs and remarks.
- **Totals** (order total, line total) are stored values. Twenty has no formula fields, so they will be calculated by a logic function later.

# Demo data

`scripts/seed-demo-data.mjs` fills a workspace with linked demo data for a Belgian non-profit: 12 people, 10 companies, 10 events with ticket types and registrations, campaigns, one-off and recurring donations, products, orders with order lines, membership types and memberships, payments, and tasks and notes on those records. When the Consents app is installed, it also adds two email types and consents with their history (granted, confirmed, withdrawn and one still pending).

Demo people have an `@example.org` address and demo companies an `.example` domain, so they never mix with real contacts. The script keeps the ids of what it creates in `.demo-data.json`, per workspace, and the clean command permanently deletes exactly those records, together with what hangs on them, such as registrations for a demo event. It never goes by name, so a real product or campaign with the same name is safe. Run both commands from this folder on the same computer; without the list nothing is deleted. Demo data added before this file existed has to be deleted in Twenty.

```bash
TWENTY_API_URL=https://your-workspace.twenty.com TWENTY_API_KEY=your-api-key yarn seed:demo
```

```bash
TWENTY_API_URL=https://your-workspace.twenty.com TWENTY_API_KEY=your-api-key yarn seed:demo:clean
```

If a workflow in the workspace links new people to a company by their email domain, the script waits for it, puts back the intended companies and removes the `example.org` company the workflow created.

# Languages

Object names, field labels, descriptions, views and the navigation are translated into the 33 languages Twenty supports, in `locales/`. Select option labels such as "Confirmed" or "Monthly" are not covered: `twenty app translations extract` does not extract them. The translations were machine-written and have not been reviewed by native speakers.

After changing a label or description, run the extract command and add the new strings to every file in `locales/`:

```bash
twenty app translations extract
```

# Development

```bash
yarn install
```

```bash
yarn test:unit
```

```bash
yarn typecheck
```

```bash
twenty app apply
```
