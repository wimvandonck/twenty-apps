const MAX_LENGTH = 40;
// A slash, "www." or a dot followed by letters, as in a web address.
const LINK_LIKE = /\/|www\.|\.\p{L}/iu;

// The first name to greet someone with in a mail. Anyone can type it on a
// public form, so one that reads like a link is left out and a long one is
// cut off: the mail must not carry a stranger's message.
export const mailFirstName = (firstName: string): string => {
  const name = firstName.trim();

  return LINK_LIKE.test(name) ? '' : name.slice(0, MAX_LENGTH);
};
