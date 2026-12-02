# Browser UI checks

Use this procedure when a claim depends on what a person sees or does in a web
page: layout, rendering, a control, a form, navigation, or state that should
survive a reload. A build, a type check, or a unit test does not load the page.
Their output does not verify the rendered interface.

## Decide whether a browser is needed

Use unit or integration tests when the claim is about logic or data shape; they
are cheaper and deterministic. A browser is needed when the claim is about what
is drawn, what responds to input, what the network and console report while the
page runs, or what persists across a reload.

Use the browser automation the project or the user's setup names, and an existing
end-to-end harness when it reaches the surface in question. This procedure does
not authorize installing a browser or a framework, or driving a production site
with real accounts or data.

## Run the real application

Start the application with the repository's own command and complete the main
flow that the change serves, from entry to its visible result. A component in
isolation or a static file is evidence about itself only. Record the start
command, the address, and the build or commit that was served.

## Read what the page reports

While the flow runs, check four things and record each:

- rendered output matches the claim;
- console errors and unhandled rejections;
- failed requests, including ones the page silently retries or ignores;
- missing assets such as images, fonts, scripts, and styles.

A page that looks right with a failing request behind it has not passed. An
error that predates the change is reported as pre-existing, with the evidence
that it does.

## Check both viewport classes

Check a desktop width and a narrow width that the product supports, and record
both sizes. Look for overflow, clipped or overlapping content, controls that
cannot be reached, and layout that only works with a pointer.

## Exercise the changed controls

Operate each changed control with realistic input. Include the states that apply
to it:

- empty input and empty data;
- invalid input and its error message;
- loading, and a slow or failed response;
- previously saved state.

State which of these do not apply and why. Clicking a control proves nothing
until the resulting state is observed.

## Reload to check persistence

When the change touches stored state, reload the page and confirm the state that
should persist is still there and the state that should reset is gone. Check the
stored record or the server response when the page could be showing a cache.

## Compare screenshots after the last edit

Take screenshots after the final change, at both widths, and compare them with
the supplied reference when there is one. A screenshot taken before a later edit
is stale evidence.

A screenshot proves appearance; interaction checks prove behavior. Neither
substitutes for the other. Fix what fails and repeat the affected flow.

## Record

Report the flow driven, the viewport sizes, the inputs and states exercised, what
the console and network showed, and where the screenshots are. List every width
or state that was not exercised as not run, never as passed. Label each claim
with [claim labels](claim-labels.md).
