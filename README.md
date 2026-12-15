# Hearth

Hearth is an offline Illinois home-buying budget. It compares home purchases, estimates cash needed upfront, and shows what remains each month after housing and other expenses.

## Open the app

Open **Hearth.html** in a current browser with JavaScript enabled. On macOS use Safari, Firefox, or Chrome. On Windows 11 use Edge, Firefox, or Chrome. If you received a ZIP, extract it first. Only the HTML file is required to run the app.

The first plan starts with blank financial inputs. The 30-year term, overtime multiplier, and zero amounts for optional costs are editable. **Try example** creates a separate fictional plan. To switch, rename, duplicate, or remove a plan, open the menu beside its name.

## Make a budget

1. On **Overview**, enter the home price, down payment in dollars or percent, annual fixed interest rate, and term in years. A down payment of 100% models an all-cash purchase. A zero-interest loan uses an explicit 0% rate.
2. Set annual property tax and homeowners insurance. Add monthly HOA dues, mortgage insurance, maintenance reserves, and extra principal if applicable. Click **Monthly housing cost** on a completed estimate for the full breakdown.
3. In **Income & expenses**, enter monthly take-home pay or annual salary and monthly deductions. Include Illinois and federal withholding, benefits, and other payroll deductions from your pay stub. When using salary, overtime can be a fixed monthly amount or base hourly rate × multiplier × average overtime hours per month.
4. Add utility bills, living expenses, and debt payments. Click a suggestion or **Custom** to add an editable row. Uncheck a row to exclude it without losing the entry. Avoid counting both card purchases and a payment for those same purchases. If you have no other expenses, use the confirmation checkbox.
5. Choose **Edit upfront costs** to enter closing costs and prepaids, agreed credits, confirmed assistance, move-in costs, and available savings. Use the full down payment and pre-deposit savings so earnest money is counted once. Add any monthly assistance loan payment under debt.
6. After entering a complete financed budget, select **Find a price for my budget** to test a target monthly balance. You can save the result as a new plan. **Compare** shows the active plan first.
7. **Loan schedule** shows yearly and monthly principal, interest and remaining balance. **Monthly CSV** exports the payment ledger. **File → Print summary** prints the active plan or lets you use your system’s PDF option.

## Illinois property tax

Select any Illinois county to identify a plan. Tax rates vary within counties. The app uses your local figures and makes no automatic assumption about the property’s assessment or your exemptions.

- **Annual bill** uses a full-year estimate or the full tax bill across all installments. Verify any exemptions shown on a prior owner’s bill.
- **Use EAV** takes the parcel’s equalized assessed value *before* exemptions. Subtract eligible exemptions in EAV dollars, floor the result at zero, then multiply by the aggregate local rate divided by 100. Enter a rate quoted as $7.25 per $100 as 7.25. EAV already incorporates equalization, including for Cook County.
- Enter any separate assessments in your budget. Enter an agreed tax proration credit once under seller and lender credits. Rates, bills, and exemptions can change.

See the Illinois Department of Revenue’s [property tax overview](https://tax.illinois.gov/research/publications/pio-16.html), [calculation on page 42](https://tax.illinois.gov/content/dam/soi/en/web/tax/localgovernments/property/documents/ptax-1-t.pdf#page=42), and [county contacts](https://tax.illinois.gov/individuals/illinoiscounties.html). For available assistance and any repayment terms, see [Illinois Housing Development Authority programs](https://www.ihda.org/lenders-realtors/lending-programs/).

## How estimates work

- The fixed-rate payment amortizes the purchase price less the down payment. For principal `L`, monthly rate `r` and `n` months, principal and interest equal `L × r / (1 − (1 + r)^(−n))`. At zero interest the payment equals `L / n`. See the [Illinois mortgage calculator](https://idfpr.illinois.gov/finlit101/calculators/basic-mortgage-payment.html).
- The schedule rounds each month’s payment and interest to cents and adjusts the final payment to clear the balance. Extra principal shortens the schedule. The payment ledger excludes taxes and insurance.
- The monthly budget uses one twelfth of each annual tax and insurance estimate. It includes the entered mortgage insurance and other costs until you change them. It models a single month at the current estimates. It does not forecast changes to taxes, income, rates, or premiums.
- A dash indicates an unknown or inapplicable amount. Missing take-home pay or missing deductions in salary mode keeps the remaining balance unknown. Enter zero when an amount is actually zero.
- The price tool searches for the highest whole-dollar purchase price that meets the monthly target. A dollar down payment stays fixed, while a percentage down payment scales with the price. Taxes, insurance, fees, and all other monthly costs stay fixed. Check the separate cash result and update local figures for the specific property. The result is a budgeting estimate. For lender terms and closing costs, compare your [Loan Estimate](https://www.consumerfinance.gov/owning-a-home/loan-estimate/).

## Save and transfer

Plans are stored in the current browser when local storage is available. Moving or renaming the file, switching browsers or devices, private browsing, or clearing browser data may make them unavailable. **Session only** means browser saving is unavailable.

Use **File → Export backup** regularly and before moving the app. Transfer the HTML and the backup together and use **File → Import plans** on the other device. Imports add plans and number duplicate names. Backups, printouts, and CSV downloads are unencrypted. Store them privately. The app has no backend, telemetry, or automatic external requests. Resource links open only when selected.

## Development

The release is self-contained. Node.js is only required to rebuild or run tests. There are no npm dependencies.

```sh
node scripts/build.js
npm test
```

- `src/model.js` contains the calculations, input checks, county list, and versioned backup reader.
- `src/app.js` contains the interface, local storage, comparisons, print summary, and exports.
- `src/index.html`, `src/styles.css`, and the two SVG files supply the layout and artwork.
- `tests/model.test.js` checks arithmetic and input handling. `tests/startup.test.js` exercises the built scripts with an in-memory document fixture. The build check confirms that Hearth.html matches source.
- For browser testing, open the release, create a fictional plan, duplicate it, change one price, compare the two plans, reload, and test a backup import. Also check a cash purchase and a missing deduction.

Keep personal backups out of Git. The included [Lucide icon license](LUCIDE-LICENSE.txt) also appears in the standalone release.
