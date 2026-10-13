// Small vibrations that make taps feel physical on the phone.
// Wrapped so a missing plugin (e.g. in a desktop browser) can never break a tap.

import { Haptics, ImpactStyle } from "@capacitor/haptics";

/** Very light tick — for keypad presses and picking a category. */
export function tapFeedback() {
  Haptics.selectionChanged().catch(() => {});
}

/** A firmer bump — for "saved!" moments. */
export function successFeedback() {
  Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
}
