# PROJECT STATE — bridge

Last updated: 2026-12-13

## Current status
- Bridge is one self-contained page, `index.html`, with no build step, no dependency and no network request. It turns two columns of numbers into a waterfall chart, a driver table and commentary.
- It has four bridge types: Price · Volume · Mix (revenue or gross margin), Rate · Usage (with the earned value cost-variance convention), Account flux (materiality thresholds and typed explanations) and Walk (with an Unexplained step when the entered end does not tie).
- Each type gives a headline slab with six tiles, an SVG waterfall, a driver table with drill-down, commentary built only from the numbers and the typed explanations, and a check line showing the residual. Exports are PNG at 2x, SVG, copy image, CSV, tab-separated copy and print.
- `tests/bridge.test.js` holds 84 tests, and `.github/workflows/test.yml` runs them on every push and pull request.
- Sum rows (2026-12-09): a row that is the sum of other rows is recognised by its figures. A row named Total, Subtotal, Grand total, Company total, Program total or Sum that ties is left out with a note. Any other row that ties is kept and named, and one line under the check line says so.
- Every sample is invented: Northwind Components, Tamarack Instruments and the Dunlin-2 program.
- Bridge is public. The source is at https://github.com/ashinde8513/bridge, and GitHub Pages serves `main` at https://ashinde8513.github.io/bridge/. The portfolio site resonance-ventures.com lists it with a card.
- A private demo copy of the page is kept outside this repository. It is the same file with the Content-Security-Policy line removed, because its host sets its own.

## Validation (2026-12-04)
- Since this section was written the page has had two more releases and now has 84 tests, and it was loaded in Playwright's Firefox on 2026-12-13 (see Recent sessions). The rest of this section is as written on 2026-12-04.
- `node --test` from the repository root: 57 tests, 57 pass, 0 fail, on Node 22 and Node 26. Expected values in the tests are worked out by hand.
- Two independent code reviews. The first, on the first build, matched the four calculations against a separate implementation in 20,000 random cases per type, and 30,000 random pastes produced no exception and no NaN. Its findings were fixed in two rounds (wording that could mislead, number parsing, stale explanations, export contents, accessibility and weaker tests). The second review checked those two rounds: 6,000 cases per type and 80,000 random pastes showed no calculation error, and it found 12 other issues (3 high, 4 medium, 5 low), which a third round fixed with tests.
- A third independent review checked the third round. Arithmetic matched the earlier code on 16,000 random bridges and the header mapping on 35 layouts. It found 6 issues, all in two places: the rule for computed lines in account flux (a typed `Gross Profit` row was counted twice, a `Subtotal` type cell stopped the load, and decorated names such as `Net Income - GAAP` were kept) and the commentary when the roll-up outweighs every named driver. All six are fixed with tests.
- A fourth independent review checked that fourth round of fixes against the build before it and found no regression. It ran 6,550 account flux files, 6,000 bridges for the commentary and about 200,000 export cells. No row was left out without a note, no file that loaded before is refused, every bridge ties, and no sentence in the commentary points at something unnamed. The gaps it listed are older than the round and are recorded under Known limits.
- Hand check after the last round: a two-item price, volume and mix case (volume 0, mix −10, price +30, total +20) and the four samples tie to the cent.
- Embedded-frame check: the page rendered in 14 of 14 sandboxed frames that allow scripts only, at 280, 300, 700 and 900 pixels and in two hidden frames, with downloads and printing hidden and copy offered instead. A frame with no width yet gets the chart at a 320-pixel fallback, and the real width is tried again for 15 seconds.
- Browser checks from a local server: no console errors; all four samples render; a modified paste rebuilds the analysis; a broken cell and missing columns show the row, the column and the fix; no page-level horizontal scroll at 1280, 375 and 320 pixels; light and dark schemes.
- Exports were checked under the Content-Security-Policy with the download and clipboard calls stubbed: the PNG is 2000 by 1200 with a valid signature, the SVG is 1000 by 600, and the tables come out as numbers.
- Offline check on the current build: opened from `file://` in headless Chrome with name resolution blocked, the page renders, the chart is drawn and nothing is logged.
- Print check on the current build: printed to PDF from headless Chrome (3 pages). The text holds no NaN or undefined and no buttons.
- Published copy: the `test` workflow passed on GitHub on the first published commit (57 of 57 tests). The hosted page is byte-identical to `index.html` here. It was opened in a browser at its public address: all four samples rendered with their charts and nothing was logged.
- Not verified: a real file download and a real clipboard write in a desktop browser; an exported file opened in Excel; Safari and Firefox; the real print dialog; a double-click from Finder; the private demo copy inside its host's viewer; a screen reader pass; chart redraw on a live window resize.

## Decisions that differ from the build spec
- The account flux bridge keeps the largest steps (8 by default) and every line over the thresholds. The spec asked for the material lines only, but that hid a $750K revenue beat inside Other.
- The headline is one sentence, and the top drivers sit on their own line under it.
- In the earned value convention the chart walks from earned value up to actual cost, while the tiles, tables and commentary state cost variance with positive as favorable. A Cost variance row ties the two.
- When every level sits far from zero the scale is cut, the first and last bars carry a break mark, and a note says so.
- The chart draws upright bars only when each bar has at least 84 pixels. Below that it draws rows, so the 10-step and 11-step samples are rows on a normal laptop pane and upright in the 1000-pixel export.
- A truncated label gets its full text from the chart's own tooltip and from the table, not from a native title.
- Percent columns export as percent numbers (4.08 for 4.08%), because a two-decimal fraction lost precision.
- Semicolon-separated files are refused with a hint, since decimal commas could be misread silently.
- On a phone the settings start folded and the main button floats at the bottom of the screen.
- Inside an embedding frame the download and print buttons are hidden and Copy SVG code is offered instead.
- No web font is loaded, because the page may not make network requests. Manrope is used where it is installed.

## Known limits
- No currency effect is separated, and there is no three-way split: the joint term sits in price and in rate.
- The `group` column gives subtotals in account flux only. The other types read it and ignore it.
- Excel workbooks and semicolon-separated files are not read.
- Long tables have no search box.
- Copy image depends on the browser allowing an image on the clipboard.
- In account flux a computed line is recognized by name: Gross profit, Operating income, Net income, EBITDA and the like, alone or decorated, whatever its type. A name that only starts like one, such as `Net income tax`, is left out too unless its type says revenue or expense. So a real account can be left out (`Contribution (401k match)`, or an untyped `Operating loss reserve`), and a computed line under a name the rule does not know, such as `Pre-tax income`, is added in as an account. The page lists every row it left out.
- When the roll-up into Other outweighs every named driver, the commentary gives its net as its own sentence and calls the named ones the largest single drivers.
- The message box shows the first six notes and folds the rest away; the fold opens on a click.
- When more than six errors stop a load, the message box shows the first six and only counts the rest.
- In account flux a computed line stays in as an account when its type says revenue or expense and its name goes beyond the forms the rule knows (`Net income YTD`, `EBITDA subtotal`, `Gross profit Q3`), or when its name is hyphenated (`Net-income`). The result is then counted twice with no note. A typed account whose name continues with before, after, less or attributable to (`Net income attributable to NCI`) is left out with a note.
- In the commentary the largest single driver is the largest in the direction of the change. A larger step the other way is named in the sentence after it.
- The export guard removes two invisible characters (U+FEFF and U+200B) before it looks for a formula sign. Others, such as U+2060 and U+200C, are left in place. Whether a spreadsheet runs a cell that starts with one of those was not tested.
- In print, the commentary and the notes can split across two pages.
- Sum rows: a total with a weak or ordinary name ("All products", "East") is kept and named, so the bridge stays doubled until the row is removed, unless it is the one row that equals all the other counted rows, which a button beside the result can leave out. In files of small round thousands a row can equal others by chance and gets the same note (24 to 35% of rows in generated account flux files of 5 to 40 lines). In a walk, a total with an ordinary name is not caught.

- A lone dash in a number cell is read as zero, the way an accounting format prints zero.
- The walk's check line can differ from the chart labels in the last digit, because each figure is rounded on its own.
- The export guard against spreadsheet formulas puts an apostrophe before text that starts with `=`, `+`, `-` or `@`, except a plain negative number such as `-0.04`.

## Exact next step
1. The inline icon line for `index.html` is on branch `fix/inline-icon`. Until it is merged, Firefox logs one console error for `/favicon.ico`. Once it is merged, load the live page in Firefox and confirm that the console is clean.
2. Then check what is still unchecked: real Safari, a real screen reader and real print.
3. Open `index.html` from Finder in Chrome and Safari. Click Download PNG, Download CSV and Copy image once each, then print one bridge. These were only exercised with stubs or in headless Chrome. Repeat them on the hosted page.
4. Try each type on a real layout with non-sensitive numbers, and add any header that is not recognized as an alias with a test.
5. Next feature, if wanted: a three-way split that shows the joint price and volume term on its own, and a currency effect.
6. Add browser checks for two behaviours no Node test can reach: a table scroller becomes a Tab stop when a resize makes it overflow, and the floating main button hides while the data box is on screen. A reviewer confirmed both by hand in Chromium.

## Recent sessions
<!-- SESSIONS:newest-first -->
### 2026-12-13 - Claude - Accessibility fixes are public
- Pull request "Leave out a row that equals all the others; keyboard and screen-reader fixes" (https://github.com/ashinde8513/bridge/pull/3) merged on 2026-12-11 as 0be4865. GitHub Pages run 48868449691 passed. The live page https://ashinde8513.github.io/bridge/ is byte-equal to the merged `index.html`.
- Loaded live in Playwright's Chromium and WebKit: 0 console messages, 0 page errors, 0 requests to another host.
- Checked in Playwright's Firefox on 2026-12-13: 8 of 9 checks pass. Served over http, Firefox logs one console error, because the browser asks for `/favicon.ico` and the page's own content policy blocks it. The fix is on branch `fix/inline-icon`, not pushed.
- Not verified: real Safari, a real screen reader, real print.

### 2026-12-11 — Claude — Leave-out control and accessibility fixes (branch fix/a11y)
- Six commits on `fix/a11y` from `main` 8458f8b (the fifth, 5ab139b, is the last accessibility round and the sixth adds one test): 6c92561 adds the leave-out control, 3839730 makes the table scrollers keyboard reachable and announces results, 56e277c offers the control only on an exact tie, and d876954 makes the offered row's note name the same sum as the line and tightens the print test.
- The control offers to leave out the one row that equals all the other counted rows, and only on an exact tie at the file's rounding. Wrong offers on 3-row account flux files at $1K to $10K: 5.57% before, 0.97% after, none inexact. A second button puts the row back, and the choice resets on new data or a new bridge type.
- The line under the check line names at most 8 rows plus "and N more".
- Table scrollers are reachable by keyboard, results are announced, and field borders pass 3:1 contrast. The last round names each table by its heading, gives every body row a row header, gives expanders `aria-controls`, makes a scroller a Tab stop only while it overflows, puts the floating main button after the results in the Tab order, and makes Leave out and Put back each speak one message.
- Reviews: one review of the control, one narrow re-check (verdict: ship), one accessibility audit and one re-measure (8 of 13 findings closed, then the last round). A final check of the whole branch at 5ab139b said ship, with 0 High and 0 Medium: no figure, export or printed text differs from d876954 in 24 page states.
- 84 tests. Browser checks in the Chromium and WebKit engines.
- Not verified: Firefox, real Safari, a real screen reader, a real printed PDF and the real clipboard.

### 2026-12-09 — Claude — Sum rows recognised by their figures
- Fault on the published page: a row named "Company total", "All products", "Sum" or "Program total" was counted as a driver, so the bridge doubled.
- Fix: a total is recognised by its figures (it equals the rows above or below it, or all other rows), not only by three names. A row named with total or sum that ties is left out and named. Any other row that ties is kept and named, and one line under the check line says so, because a word such as "Company" or "All" is common in real names.
- Four independent review passes. The last one found, on 240,000 random pastes with no total rows, no bridge that differs from `main`. Planted totals counted with no note: 0 in price, volume and mix and in rate and usage (the round before: 672, 596 and 618 by name class); 3 unnamed in account flux (was 623, 543 and 637); 92 with a weak name in walk (was 684). Following the notes reaches the true bridge in every file of the first three types. Verdict: ship, no open high or medium.
- 73 tests. Browser checks in the Chromium and WebKit engines: 18 of 18, and the new line sits directly under the check line at 1280 and 375 pixels.
- Published the same day: pull request 1 merged as cc1b0c4, and GitHub Pages serves the new page, byte-identical to `index.html`. On the live page, in the Chromium and WebKit engines, a table ending with an `All products` row gets the line under the check line, and one ending with a `Company total` row has that row left out with a note and shows the true bridge.
- Not verified: Firefox, real exported files, and a file with thousands of noted rows.

### 2026-12-04 — Claude — Second review and third fix round
- A second independent review of the two fix rounds found no calculation error and 12 other issues, now fixed with tests: a number too large to hold and a number with a sign on both sides are refused; a typed account whose name starts like a computed line is kept; Budget, Plan or Prior year is the base whatever the column order; the walk's commentary counts an Unexplained step and says "partly offset" only when that holds; a second start or end row is reported, not taken; the roll-up into Other is never named as a driver; the export guard covers control and zero-width characters before a formula sign; the earned value check line states cost variance with the tile's sign; an explanation is cleared when a line's type changes.
- Every note can now be read: the two standing notices come first, six notes show, and the rest sit in a fold.
- A third review of that round found 6 issues, fixed with tests: a computed line in account flux is left out whatever its type and whatever decoration its name carries, a name that only starts like one stays in when its type says revenue or expense, the commentary states the roll-up's net when it outweighs every named driver, and a zero-width character inside exported text no longer becomes a space.
- Published the same day: the repository is public, the `test` workflow passed on GitHub and GitHub Pages serves the page. The card on resonance-ventures.com links to it.
