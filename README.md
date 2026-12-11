# Bridge

Variance bridges and commentary from two columns of numbers.

Bridge is one HTML file for the analyst who has plan and actual (or prior year and current year) and has to explain the gap by the end of the day. Paste the cells from Excel and it returns the waterfall chart for the deck, the driver table, and two to four sentences of commentary for the email. It covers four jobs:

- **Price · Volume · Mix**: why revenue or gross margin moved, split into volume, mix, price, unit cost, new items and discontinued items.
- **Rate · Usage**: a two-factor cost variance, for example labor cost split into rate and hours. It includes the earned value convention used in program finance, where the result is a cost variance and a positive number is favorable.
- **Account flux**: budget against actual for a list of accounts, with favorable or unfavorable on every line, a materiality test, and a box for your explanation of each line.
- **Walk**: a free-form bridge from a start value to an end value, for estimate-at-completion walks, profit walks, cash walks and headcount walks.

There is no build step, no dependency, no account and no network request.

## Run it

To try it without installing anything, open the hosted page at https://ashinde8513.github.io/bridge/. GitHub Pages serves it from this repository's `main` branch, and it opens with an invented sample. Read [Using this with work data](#using-this-with-work-data) before you paste anything of your own.

To run your own copy, open `index.html` in a browser. It works from a double-click (`file://`), from any static host, and with the network disconnected.

1. Pick the bridge type.
2. Copy the cells in Excel and paste them into the data box, or drop a CSV file on it. The first row is the header.
3. Read the headline, copy the commentary, and download the chart as PNG or SVG. Tables copy as tab-separated text for Excel or download as CSV.

Each type loads an invented sample so the page is never empty. `samples/` holds the same samples and a starter template for each type.

Header names are matched loosely. `Plan units`, `units_plan` and `PY Units` all count as base units. `$`, thousands separators, `(1,234)` negatives and `%` are read. A comma counts only as a thousands separator, so `1,5` is reported as an error instead of being read as 15. A cell that cannot be read is reported with its row number, its column and the fix. Rows whose name starts with Total, Subtotal or Grand total are left out, and the page says so. A row is also a total by its figures. Its amounts (units and stated revenue, quantity and stated amount, base and actual, or a walk step) are compared with sums of other rows: every run of rows directly above it or directly below it, of any length; the rows back to the start; and every other row. Each sum is tried twice: over the rows whose names hold no total word, and over those plus the rows with a weaker word that were not read as totals, so a real line such as `Group insurance` is counted inside a total like any other line and does not end a section. Only a row with a strong word, or one that ties, ends a section. Runs above a row are also tried without the rows that tied before it, and once every row is read, the rows from a row to the end are tried without the rows that tied, which finds a grand total over ordinary-named subtotals and an ordinary-named total in the middle of a nest. Prices and rates are averages on a total row, so they are never compared, and an amount worked out from units × price is not either. A tie allows half a rounding unit per summed row, or 0.1%, whichever is larger. The unit is the largest power of ten that divides every figure in the column, at most 1,000, so 0.01 for cents. So in a file of round thousands a row within 500 per summed row of a sum reads as equal: 10,000 against two rows that add to 9,000 is a tie, and the note states the difference of 1,000. A sum needs two rows, except that a row whose name ends with total may equal the single row before it. Any other row whose figures repeat the row above it exactly, or the walk step below it, is named as equal to that row and counts as a tie, so a total over a group of one row does not hide the totals above it. A row that ties is left out when its name holds total or subtotal, or is only `Sum`. Any other row that ties is kept and named, including one with a weaker word (sum inside a longer name, all, overall, combined, consolidated, company, group): in coarse figures a real line such as `Company cars` can equal two others exactly, so the page names it and leaves the choice to you. Each note names exactly the rows it summed, for example rows 3 to 8 except row 5. Past twenty notes of a kind, one line lists the other rows by number. A row that starts with Total is left out whatever its figures, and when it does not tie the note shows it beside the sum of the rows next to it. A walk step with no total word is never read as a total, because one figure ties by chance; an end row shows any double count as Unexplained. A walk step with a weaker word that ties is kept and named. A row that holds the word total and does not tie is kept and named, so it is never counted in silence. `All other` is a remainder, not a total. Small round figures tie by chance, and a chance note never changes the bridge, since the row stays counted. In generated files with no total rows, chance notes fell on about 8% of rows in account flux and walk files of round thousands from 1,000 to 10,000, on 3% to 6% from 1,000 to 40,000, on under 0.4% where figures run from 20 to 2,000 rounding units, and on almost none in cents; in price, volume and mix files they stayed under 0.3%. Where two sets of rows have the same sum, a note may name the other set: 18 of 16,331 notes in one test. Not caught: a total whose rows are not next to each other and whose name holds no total word; a total over a group of one row whose figures differ from that row by rounding; a run that starts more than 16 tied rows back once the tied rows are skipped; and, where many runs have the same sum, a run past the 256 checked for each row. In account flux a computed line is left out as well, whatever its type: Gross profit, Gross margin, Operating income, Operating profit, Operating result, Operating loss, Net income, Net profit, Net loss, EBIT, EBITDA, Contribution or Contribution margin, alone or decorated (`(loss)`, `%`, `$`, `- Total`, `margin`, `Adjusted`, `before tax`, `attributable to`). A row whose name only starts with one of those, such as `Net income tax`, is left out too unless its type says revenue or expense. Kept, a computed line would double the result, so when in doubt the row goes and the page names it. Rename a row to keep it. A `Forecast` column is read as the newer column beside a budget and as the older column beside actuals. When a file has Budget, Forecast and Actual together, Budget and Actual are compared and Forecast is left unused. In account flux, a `type` and a `favorable_when` value that disagree on one row stop the load.

When a counted row may be a total, the page says so in one line under the chart, beside the check line, and the notes under the data box name the rows it equals. When exactly one counted row equals the sum of all the other counted rows, within half a rounding unit and not merely within the allowance for a note, a button beside that line leaves it out and rebuilds the bridge, its commentary and every export; the page says so beside the result and in the notes, a second button puts it back, and the choice resets when the data or the bridge type changes.

The share of rows that get a chance note grows with the length of the file: in generated account flux files of 5 to 40 lines with amounts of $1K to $40K in whole thousands, a note fell on 24 to 35% of rows.

## The formulas, and why each one adds up

### Price, volume and mix

Volume, mix and price are worked out on items sold in both periods. For those items, write q for units, p for price, Q for total units, R for total revenue, and P̄0 = R0 ÷ Q0 for the base average price.

| Effect | Formula |
|---|---|
| Volume | (Q1 − Q0) × P̄0 |
| Mix | Σ q1 × p0 − Q1 × P̄0 |
| Price | Σ (p1 − p0) × q1 |
| New items | the actual revenue of items with no base units |
| Discontinued items | minus the base revenue of items with no actual units |

Why it adds up: volume + mix = Σ q1 × p0 − Q0 × P̄0 = Σ q1 × p0 − R0, and price = R1 − Σ q1 × p0, so the three sum to R1 − R0 for continuing items. New and discontinued items add their whole revenue, which is their whole change. The total is the change in revenue to the cent.

Price is revenue ÷ units when the file gives revenue instead of price. A line with revenue but no units in a period cannot be split, so its change is shown as its own step, "Lines without units".

**Gross margin.** When both unit cost columns are filled, the same bridge can be run on gross margin. With unit margin um = p − c and ūm0 = base gross margin ÷ Q0:

| Effect | Formula |
|---|---|
| Volume | (Q1 − Q0) × ūm0 |
| Mix | Σ q1 × um0 − Q1 × ūm0 |
| Price | Σ (p1 − p0) × q1 |
| Unit cost | −Σ (c1 − c0) × q1 |

Why it adds up: volume + mix = Σ q1 × um0 − base gross margin, and price + unit cost = Σ q1 × um1 − Σ q1 × um0, so the four sum to actual gross margin − base gross margin.

### When price-volume-mix is meaningless

Mix compares each item with the average price of a unit. That only means something when a unit of one item is comparable with a unit of another: cases with cases, seats with seats. If the list mixes hours, licenses and tonnes, total units and the average price are meaningless, and so are volume and mix.

Tick **Units are not comparable across items** in that case. Volume and mix are replaced by one volume effect per item, (q1 − q0) × p0, and price stays (p1 − p0) × q1. Per item these sum to q1 × p1 − q0 × p0, so the bridge still ties to the change. The page switches to this form by itself when base units net to zero, and says so.

### Rate and usage

| Effect | Formula |
|---|---|
| Rate variance | (r1 − r0) × q1 |
| Usage variance | (q1 − q0) × r0 |

Why it adds up: (r1 − r0) × q1 + (q1 − q0) × r0 = r1 × q1 − r0 × q0, the change in cost. Rate is amount ÷ quantity when the file gives amounts instead of rates. New and dropped items are handled as in price-volume-mix.

**Earned value convention.** The base is earned hours at the budgeted rate, and results are stated as cost variance, CV = BCWP − ACWP: budgeted cost of work performed (earned value) less actual cost of work performed. A positive number is favorable.

| Effect | Formula |
|---|---|
| Rate variance | (r0 − r1) × q1 |
| Efficiency variance | (q0 − q1) × r0 |

These are the two formulas above with the sign reversed, so they sum to r0 × q0 − r1 × q1 = CV. The page picks this convention when the headers say earned, and the wording follows it. The chart walks from earned value up to actual cost; the tiles, tables and commentary state the same amounts as cost variance.

### Account flux

Change = actual − base. Change % = change ÷ |base|, and is blank when the base is zero. Operating result = revenue − expense. In the bridge a revenue line moves the result by its change and an expense line by minus its change, so the steps sum to the change in the result. A file with only expense lines bridges total expense, and a file with only revenue lines bridges total revenue.

A line is marked for explanation when its change is larger than both thresholds: an amount (default $50,000) and a percent of base (default 10%). When the base is zero the amount alone decides. The defaults are placeholders for your own policy. The bridge shows the largest steps (8 by default; the Steps shown setting runs from 3 to 20) and every marked line, and rolls the rest into "Other (n lines)".

### Walk

End = start + Σ amounts. When you enter an end value that differs, the gap is shown as a step labelled Unexplained, and the commentary says so. A row with the category `subtotal` draws a running total. A long walk is trimmed to its largest steps in the same way as account flux, unless it has subtotal rows, which pin the order.

## Sign conventions

- Revenue and gross margin: higher is favorable.
- Cost in Rate · Usage: an increase is unfavorable. In the earned value convention the amounts are stated as cost variance, so positive is favorable.
- Account flux: a revenue line is favorable when it rises and an expense line when it falls. The operating result is favorable when it rises.
- Walk: you choose. Higher is favorable for profit and cash, and unfavorable for cost and estimates at completion.

Every step shows its direction three ways: a colour, a sign with an arrow, and the letter F or U (the word in tables). Colour is never the only cue.

## Commentary

The sentences are assembled from the numbers and from the explanations you type. They state the total, the largest drivers with amounts, what offsets them, anything unexplained, and the lines over the materiality thresholds. The page never guesses a cause. Check the figures before you send them.

## Tests

```bash
node --test
```

Run it from the repository root. It needs only Node (built and checked on Node 22 and Node 26); nothing is installed. `tests/bridge.test.js` loads the calculation block out of `index.html` and checks each identity above to the cent on fixtures whose expected numbers are written out by hand. It also covers new and discontinued items, revenue-only input, zero and blank cells (blank results, never NaN), favorable and unfavorable logic, the roll-up into Other, the walk's unexplained step, number parsing, header aliases, the wording of the commentary, export escaping, a syntax check of every script on the page, and a smoke test that draws the chart for every sample at phone, desktop and export widths. GitHub Actions runs the same command on every push.

## Limitations

- No currency effect is separated. Convert both columns at one rate first if exchange rates moved.
- There is no three-way split. The joint term, (p1 − p0) × (q1 − q0), sits in price and in rate, which is the textbook convention.
- Numbers are read in US format: a point for decimals and a comma for thousands. A decimal comma such as `12,5` is refused with an error that names the row and the column.
- Semicolon-separated files with decimal commas are not read. Paste from Excel, or export with commas.
- Excel workbooks are not opened directly. Paste the cells or save the sheet as CSV.
- The `group` column gives subtotals in account flux only. Price · Volume · Mix and Rate · Usage read it and ignore it.
- Copy image needs a browser that lets a page write an image to the clipboard. The PNG download does not depend on it.

## Using this with work data

The page runs entirely in the browser tab. It has no code that sends data anywhere, its Content-Security-Policy line blocks network requests, and it keeps data in memory only, so the numbers are gone when the tab closes. You can check this by reading the source, or by disconnecting from the network and using it.

That describes the page. It does not settle whether you may use it at work. Your employer's rules decide where company financials may be loaded and which tools are approved, and those rules apply to a local HTML file as much as to a website. Get approval before you use Bridge on real company or program data.

Every sample in this repository is invented: Northwind Components, Tamarack Instruments, the Dunlin-2 program and all of their numbers are made up, and any likeness to a real company or program is unintended.

## Sources

- Horngren, Datar and Rajan, *Cost Accounting: A Managerial Emphasis*: flexible-budget price and efficiency variances, and sales-mix and sales-quantity variances.
- Cost variance = BCWP − ACWP is the standard earned value definition, as used with EIA-748 earned value management systems.

## Layout

```
index.html                 the page: styles, calculation block, interface
tests/bridge.test.js       node:test suite
samples/                   one sample and one template per bridge type
.github/workflows/test.yml runs node --test
```

MIT License. © 2026 Resonance Ventures LLC.
