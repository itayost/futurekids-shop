// A field that people never see and bots fill in. The server answers success and
// drops the message when it holds anything, so the data-* attributes tell password
// managers to leave it alone. Clipped, not display:none (some bots skip those) and
// not moved off-screen, which makes a right-to-left page scroll sideways.
export function HoneypotField() {
  return (
    <input
      type="text"
      name="website"
      tabIndex={-1}
      autoComplete="off"
      aria-hidden="true"
      data-lpignore="true"
      data-1p-ignore="true"
      data-bwignore="true"
      data-form-type="other"
      className="sr-only"
    />
  );
}
