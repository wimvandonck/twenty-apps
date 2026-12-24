# Form Builder

A Twenty app for building public forms that create or update linked records, and embedding them on any website.

# Building a form

Open **Forms → Form builder** in the sidebar, or use the **Open in form builder** button on a form's record. The page shows the editor on the left and a live preview of the form on the right. In the header you pick or create a form, switch **Published** on or off, and save or discard your changes.

- **Fields** – add the records a submission writes and, per record, the fields to ask for. Each record is always created, or updates an existing record when a text or email field you choose matches. Twenty keeps email addresses of people and web addresses of companies unique, so a record that would be a second one with the same address is treated as a match too, also with **Always create**. An update only fills fields that are still empty, links to other records included, because anyone can type someone else's email address. A field of several parts, such as a name or an address, counts as filled when any part is; a box that isn't ticked can still be ticked, but not unticked. Tick **Replace details that are already filled in** to overwrite them anyway, for a form that only people you trust can open. Per field you set the label, a default value, whether it is required and whether it is hidden. **Add page break** splits the form into steps; a break can carry a title for the step it starts. Records, fields and page breaks can be reordered and removed. Fields Twenty requires are added automatically and cannot be removed; system and read-only fields are never offered.
- **Links** – choose two records and the builder finds how they relate: through a relation field in either direction, or through a junction object such as note targets. When there are several ways, you pick one. Two objects without any relation in Twenty cannot be linked until you add a relation field in the data model.
- **Lists** – add the person of a submission to one of Twenty's lists, always or only when the visitor ticks a box whose text you write. Needs a person record in the form. Someone who is on the list already is not added twice. With the Consents app, the person joins a list that requires consent once they have confirmed by email. A list that requires an email type in the Consents app always has a box, and ticking it also asks for that consent. This follows the list: when it starts requiring an email type later, forms that are already saved get the box too. A list that is deleted in Twenty disappears from the form.
- **Consents** – ask the person of a submission for consent to an email type of the Consents app, with a box that starts unticked and the text you write next to it. The text, the form, the browser and the language are kept with the consent as proof, and the person confirms by email before it counts. A box can be required to send the form. The box disappears from the form when its email type is switched off or deleted. Needs the Consents app and a person record in the form.
- **Choices and total** – let visitors choose existing records with a quantity, such as tickets of an event or products. Pick the object to choose from and the object each choice becomes; the builder works out the rest from the data model: the price, the quantity field or one record per unit (one registration per ticket), the records of the form each one belongs to (the order, the attendee) and fields to copy from the choice (the event of a ticket type). Offer only some records, such as available ticket types of one event. Prices always come from Twenty, never from the browser. Records of people, payments, memberships, consents and workspace members can't be offered as choices. A choice without a price is free; one whose price can't be read or is in another currency than the form's is not offered. Without **Calculate a total** the form has no currency, and each price keeps its own. One submission creates at most 50 choice records. **Calculate a total** adds up the choices and amount fields the visitor fills in, such as a donation, shows that total on the form, writes it into fields such as an order's total, and creates a payment with status Open, paid by the form's person and linked to the records and choices that point at a payment. A record that updates an existing one never receives the total or the payment, since it may have been paid already. With **Pay online with Stripe** and the Stripe payments app installed, the visitor goes to Stripe Checkout right after sending; the submission is saved either way. When the payment can't be started, the visitor reads that the submission is saved but not paid yet.
- **Settings** – title, description, submit button and the message shown after submitting.
- **Share** – the public link and the embed code, once the form is published and saved. A website that got its embed code from an earlier version needs the new code, or the form keeps its first height. In an embedded form, paying online goes through a button that opens the payment page in a new tab, because Twenty doesn't let an embedded page send the visitor elsewhere.

To keep a public form from being flooded, one visitor can send it at most 20 times per 10 minutes, mistakes included, and it accepts at most 200 submissions in total in that time. After that, visitors are asked to try again later. People behind one shared internet connection, such as a school, count as one visitor.

A default value prefills a visible field. A hidden field is not shown to visitors and gets its default, if it has one, whatever is posted. A required field can only be hidden once it has a default that fills it. Every field type can have a default, including the parts of a name, an amount with its currency and an address. A date can default to **Today** and a date and time to **Now**, worked out when the form is opened, or when it is submitted for a hidden field (then in UTC).

# Steps

A form with page breaks shows one step at a time, with **Next** and **Back** buttons and "Step 1 of 3" above it. A step is checked before the visitor moves on. Breaks that would leave a step without visible fields are ignored.

# Prefilling from the link

Visible fields can be filled from the link: add `?person.emails=ann@example.com` to the form's address, made of the record's key (the object's name, such as `person`, or `person2` for a second one) and the field's name in Twenty. Parts of a field get a third name, such as `person.name.firstName`. In an embedded form, add them to the `src` of the iframe; the embed code keeps resizing it.

# Languages

The builder and the object labels are translated into the 33 languages Twenty supports, in `locales/`. The texts the public form adds itself (part labels such as "First name", validation messages) are in `src/constants/public-form-messages.json`. The public form follows the visitor's browser language; add `?lang=nl-NL` to the link to force one. The translations were machine-written and have not been reviewed by native speakers.

After changing a string in the builder, update every file in `locales/` by hand. `twenty app translations extract` only sees strings in the front component's own file, not in the components it imports.

# How it works

| Part | Where |
| --- | --- |
| `Form` object with its `definition` (JSON) and `isPublished` fields | `src/objects`, `src/fields` |
| Builder page | `src/front-components`, `src/page-layouts/form-builder.page-layout.ts` |
| `GET /forms/:formId` – serves the form as an HTML page | `src/logic-functions/render-form.ts` |
| `POST /forms/:formId` – validates a submission and writes the records | `src/logic-functions/submit-form.ts` |

Both routes are public. A submission can only set the fields stored in the form's definition, only on published forms, and is validated in full before anything is written. If a write fails halfway, the records and list memberships that submission created are removed again and an existing record it updated gets its old values back. Existing records are updated after everything else, and consent is recorded last. When Twenty's limit on requests is reached, a submission waits for it for up to half a minute. A hidden input catches simple bots.

Supported field types: text, number, boolean, date, date and time, select, multi-select, emails, phones, links, full name, currency, address, rich text and relations to one existing record. A link must be a web address; `https://` is added to one typed as `example.com`. A phone number without a country code is taken as Belgian, and one that can't be a phone number is refused with a message at that field. An unticked box that isn't required is written as false, so it can untick the value of a record that is updated.

A **relation** field, such as the event of a registration, shows the records that exist in Twenty when the form is opened (up to 200, by name), and a submission can only pick one of them. Hide it with a default to fix the record, for example one event per form; a hidden default may point at any record that exists. Relations to people, payments, memberships, consents and workspace members are never offered, so a visitor can't attach a submission to someone else's record or see their names. Relations between records of the same submission still go through **Links**.

# Development

```bash
yarn install
```

```bash
yarn test:unit
```

```bash
twenty app typecheck
```

```bash
twenty app apply
```
