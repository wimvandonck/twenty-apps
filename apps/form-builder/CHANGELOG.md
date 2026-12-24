# Changelog

All notable changes to this application are documented in this file.

## 0.1.0

- Initial application scaffolded with `twenty app init`
- Forms and the form builder grouped in a Forms folder in the sidebar
- Choices can no longer offer people, payments, memberships, consents or workspace members; such choices in a saved form are left out, and the rest of the form keeps working
- A failed submission no longer leaves a matched record updated
- A default can be chosen for a relation field, so a required one can be hidden
- The total on the form includes the amount fields that count
- Choices work without **Calculate a total** when prices are not in EUR
- An embedded form keeps resizing when `lang` or prefill values are added to its address
- Save is available when opening a form changed it, such as a field that became required
- Dates that don't exist, numbers too large to store and links that are not web addresses are refused with a message per field
- An unticked box that isn't required is written as false
- The bot trap has a name browsers don't fill in, and the submitted language is only kept when the form exists in it
- A submission that matches an existing record only fills its empty fields, so nobody can overwrite a known person's details by typing their email address. **Replace details that are already filled in** brings back the old behavior per record, with a warning
- In 10 minutes, a visitor can send a form at most 20 times and a form accepts at most 200 submissions; attempts with mistakes don't count towards those 200
- When a list starts or stops requiring an email type, saved forms follow at once
- When the online payment can't be started, the visitor is told that the submission is saved but not paid
- Coming back to the form with the browser's back button makes the send button work again
- The total is also shown on a form with only amount fields
- Text fields accept at most 5000 characters
- A phone number without a country code is taken as Belgian, `00` as `+`, and a number Twenty refuses gives a message at that field instead of losing the submission
- An embedded form resizes and can go to the payment again. Replace the embed code on your website with the new one from **Share**
- Adding a record or choices in the builder keeps their links to the other records right
- The payment exists before the choices that point at it, and consent is recorded last; when that fails, a matched record gets its old values back
- A submission waits up to half a minute when Twenty's limit on requests is reached, instead of failing at once
- A stored form the builder can't read shows a warning and is not overwritten unnoticed
- Mistakes in an amount name the field, a list box that asks for consent is never ticked beforehand, and a form is created once on a double click
- The payment page only gets the payer's email address when the visitor typed it as the one that matched
- Someone Twenty knows already can send a form that always creates a person: the known record is used and only its empty fields are filled. Before, Twenty refused the second record with the same email address and the visitor only saw an error. The same goes for a company with a known web address
- When Twenty is busy, the page and a submission wait a moment, and then show a message instead of failing without one
- The box of an email type that was switched off or deleted disappears from the form, and so does a list that requires it. Before, ticking it made every submission fail
- An email address Twenty would refuse gives a message at that field
- **Calculate a total** only proposes a payment in a workspace that has payments
- The builder opens a form from its record page also when there are more than 200 newer ones
- A payment page that doesn't open in time shows that the submission is saved but not paid
- A company is recognized by its domain, also when the address is typed with www. or with a page behind it
- Two different people with the same email address in one submission get a message, also when the form updates existing people; before, one of the two was lost
- A list that was deleted in Twenty disappears from the form
- The Consents app gets a limited time to answer, so a submission that fails can always be undone
- A form that holds the same list twice adds the person once instead of failing
