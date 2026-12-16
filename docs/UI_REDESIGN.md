# Review desk UI

The interface is a review desk for developers triaging GitHub pull requests. The visual direction is calm, precise, and slightly warm: paper-like neutrals, graphite text, and green or red only where the code or status calls for it. The recurring detail is a real diff gutter with a line number and side marker.

## Before and after

- The landing page used a generic headline and a small text card. The new one shows a before-and-after code change with the specific finding it produced.
- The overview used three equally prominent rounded cards. The new grouping reads as a compact metrics strip followed by the repository list and a quiet single-series category chart.
- The repository history used a wide table that needed sideways scrolling on a phone. Each review now wraps its details while retaining meaningful status, counts, costs, and duration labels.
- Review details group findings by file and mark the changed line in a gutter. Severity is text as well as color. The settings form retains its fields, endpoints, permissions, and feedback, with clearer keyboard focus and save state.
- Both themes use the same scale, spacing, and contrast rules. No animation or image is required for the UI to make sense.

This is a frontend-only change. Authentication, webhooks, queueing, LLMs, and review posting are unchanged.

Design guidance: [Unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky (CC BY 4.0). Its design review method informed this adaptation; no third-party skill code was installed or run.

## Theme switch

The header switch changes the entire app between light and dark. It follows the
device preference until a choice is made, then remembers that choice locally,
including across tabs. The switch moves and trades its sun/moon icons on normal
motion settings, stays keyboard accessible, and switches instantly when Reduce
Motion is enabled. It does not require a login or write to GitHub or the API.

### Grayscale theme and switch motion

Light mode uses paper-gray surfaces; dark mode uses charcoal. Amber and red mark warnings and errors; lavender is used for informational and
completed labels. Headings use self-hosted Space Grotesk (SIL OFL), with system
text for longer reading and monospace for code. The theme switch reveals
the new page in a circle centered on the control, including when activated by
keyboard. Browsers without same-document View Transitions fade the page surface;
reduced-motion preferences disable both effects. System and cross-tab theme
changes do not trigger a reveal.

Reference: [MDN’s View Transition API animation example](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API/Using#customizing_your_animations).
