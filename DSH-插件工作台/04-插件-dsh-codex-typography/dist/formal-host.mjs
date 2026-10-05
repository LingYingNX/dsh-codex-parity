/**
 * dsh-codex-typography — host half.
 *
 * Deliberately empty. This plugin is browser-only: it restyles the reasoning
 * transcript, and the transcript lives entirely in the web client. The node half
 * exists only because the host loader builds its plugin tree from each bundle's
 * `cordis.patch.yml`, so a browser-only surface still needs a node entry to be
 * discovered at all — the same shape the official client-surface packages use
 * (see @deepseek-ai/dsh-client-ui-settings-shell, whose host half is an empty
 * `apply` with the identical rationale).
 *
 * `inject` is empty on purpose: naming a service here that only the web-app layer
 * provides (such as `connection`) would make the loader report this plugin as
 * `pending (waiting for service: ...)` in a base-only profile and never call
 * `apply()`, leaving it silently inert with no error anywhere.
 */

export const name = 'dsh-codex-typography'

export const inject = []

/** No host-side behaviour: all of this plugin's work happens in the client half. */
export function apply() {}
