/*
 * Public built-in AI configuration for Pocketly's optional AI answers.
 *
 * The key below is shipped to every visitor of this static site. It is only
 * suitable for a free-tier, rate-limited key that you are willing to rotate:
 * restrict it to this site's domain in Google AI Studio / Google Cloud and
 * remove or replace it if usage looks wrong. Visitors can override or turn
 * it off in Accounts & Security -> AI answers (stored only in their browser).
 * To use a different provider or model, edit the values below.
 */
(function (root) {
  root.POCKETLY_AI_DEFAULT = {
    provider: "gemini",
    model: "gemini-3.8-flash",
    apiKey: "AQ.Ab8RN6JvTiur8PhptPn6HW9xdC0u5ua8Gm4tiA66zK64c3SxMQ"
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
