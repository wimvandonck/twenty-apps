# Changelog

All notable changes to this application are documented in this file.

## 0.1.0

- Initial application scaffolded with `twenty app init`
- Forms and the form builder grouped in a Forms folder in the sidebar
- Choices can no longer offer people, payments, memberships, consents or workspace members; a form saved with such choices is unavailable until they are removed
- A failed submission no longer leaves a matched record updated
- A default can be chosen for a relation field, so a required one can be hidden
- The total on the form includes the amount fields that count
- Choices work without **Calculate a total** when prices are not in EUR
- An embedded form keeps resizing when `lang` or prefill values are added to its address
- Save is available when opening a form changed it, such as a field that became required
- Dates that don't exist, numbers too large to store and links that are not web addresses are refused with a message per field
- An unticked box that isn't required is written as false
- The bot trap has a name browsers don't fill in, and the submitted language is only kept when the form exists in it
