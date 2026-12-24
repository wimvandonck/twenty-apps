# Changelog

All notable changes to this application are documented in this file.

## Unreleased

- The webhook answers 500 when Twenty can't be reached, so Stripe sends the event again instead of leaving a paid payment pending
- A payment only becomes paid when Stripe received exactly its amount and currency
- `POST /s/stripe/checkout` refuses a `paymentId` that is not a UUID and return addresses that are not `https://`
- Checkouts open for every locale: languages Stripe Checkout doesn't have fall back to the visitor's browser language, and `pt-BR`, `zh-TW` and the like are kept
- Money received for a payment that is already paid or refunded, or was deleted, is reported in the function's log instead of passing unnoticed
- A failed bank payment no longer goes back to pending when Stripe's events arrive out of order, and a cancelled payment stays cancelled when its checkout expires
- The thank-you page no longer says a payment went through while a bank payment is still being processed
- Amounts in three-decimal currencies (BHD, JOD, KWD, OMR, TND) are no longer ten times too small
- `POST /s/stripe/checkout` takes `"prefillEmail": false`, so a payer's email address isn't shown to someone who may be someone else
- Opening a checkout closes an older one that is still open, also when the status of the payment was changed by hand

## 0.1.0

- `POST /s/stripe/checkout` opens a Stripe Checkout for an open payment of the Nonprofit app
- A webhook records paid, pending, failed and expired checkouts on the payment, with the method used
- Thank-you and cancel pages in Dutch, French and English
