// The state the preferences page showed when it was rendered: per email type
// whether it was on, per list whether the person was a member.
export type ShownPreferences = { emailTypes: Record<string, boolean>; lists: Record<string, boolean> };
