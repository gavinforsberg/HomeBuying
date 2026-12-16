# Hearth

Hearth is a standalone Illinois home-buying budget for macOS and Windows 11. It compares home purchases, estimates cash needed upfront, and shows what remains each month after housing and other expenses. Tauri embeds the interface in its own window. SQLite stores plans on this computer.

## Open the app

- **Mac** — If you received a ZIP, extract it first. Copy `Hearth.app` to Applications and open it. The universal app targets macOS 12.3 or later on Apple silicon and Intel.
- **Windows 11 x64** — Run `Hearth-Windows-x64-Setup.exe` and launch **Hearth** from Start. The installer works offline and assumes the Microsoft Edge WebView2 Runtime is installed. It installs for your Windows account.
- These local builds have no distribution certificate. The Mac app is ad-hoc signed and has not been notarized. Windows may show an unknown-publisher warning. No account, server, Excel installation, or browser tab is needed.

**Moving from the original browser version** — Open the original `Hearth.html` at the same location in the same browser. Select **File → Export backup**. Open the desktop app and select **File → Import plans**, choose the JSON file, and confirm. Check your plans before removing the browser copy. The desktop app does not read your browser profile or the original workbook.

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

## Local storage and recovery

**Saved locally** means the latest valid edits were saved to SQLite. The desktop app saves as you edit. Use the confirmation button to apply changes inside dialogs. Closing the app waits for outstanding saves. If a save fails, use **Retry save** or export a backup before quitting. If another open copy has already saved a newer revision, export your edits, reopen Hearth, and import them as separate plans.

Choose **File → Show data folder** to open the folder with `hearth.sqlite3` and `Backups`.

- macOS uses `~/Library/Application Support/com.hearthbudget.illinois/`.
- Windows uses `%LOCALAPPDATA%\com.hearthbudget.illinois\`.
- Hearth keeps up to seven daily JSON snapshots. It creates a copy on the first save of the day and refreshes it on normal exit. Use **File → Import recovery copy** to choose one. Older snapshots may contain previously deleted plans.
- Use **File → Export backup** for a separate copy of all plans, especially before changing computers. Import it with **File → Import plans**. Only an untouched initial blank plan is replaced. Other plans are preserved, with numbers added to duplicate names. The loan CSV is for analysis and cannot restore plans.
- Data stays on each computer. Hearth has no cloud sync, telemetry, update service, or app server. Selecting a public reference opens it in the system browser without passing budget inputs. SQLite, backups, CSVs, and printouts are unencrypted. Keep private copies in a protected location. The packaged Windows uninstaller leaves your budget folder intact.

## Development

Install Node.js 18 or newer, npm, stable Rust, and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). Use Xcode command line tools on Mac. On Windows, use the MSVC Rust target, Visual Studio C++ build tools, and WebView2. The packages include the SQLite engine and all UI assets. End users need no developer tools.

```sh
npm ci
npm test
npm run test:native
npm run desktop:dev
```

`npm run build` prepares the desktop interface in `dist/`. The test and development scripts include this step. `npm run desktop:dev` launches the embedded interface through Cargo without running a web server. Stop and restart that command after editing the source. Development runs share the installed app's data directory. Use temporary test data or export a backup before manual testing. The automated Rust tests use isolated temporary directories.

### Package on the target OS

- For a [universal macOS build](https://v2.tauri.app/distribute/macos-application-bundle/), run `rustup target add aarch64-apple-darwin x86_64-apple-darwin` followed by `npm run desktop:mac`.
- For a [Windows installer](https://v2.tauri.app/distribute/windows-installer/), run `npm run desktop:windows` on Windows 11 x64.
- See the `bundle` directory in the selected target's release folder under `src-tauri/target`. Code signing and notarization for public distribution require separate credentials.

### Local packaging without a file watcher

The following works from the repository root on a Mac with the Rust targets above. To cross-compile the Windows installer on the Mac, install cargo-xwin, LLVM and NSIS, and add the `x86_64-pc-windows-msvc` target. Build tools may need to fetch dependencies. The app and the installer run offline.

```sh
npm run build
export CARGO_TARGET_DIR="$PWD/src-tauri/target"
cargo build --manifest-path src-tauri/Cargo.toml --release --locked --target x86_64-apple-darwin
cargo build --manifest-path src-tauri/Cargo.toml --release --locked --target aarch64-apple-darwin
release="$CARGO_TARGET_DIR/desktop"
sh scripts/package-macos.sh "$CARGO_TARGET_DIR/x86_64-apple-darwin/release/hearth" \
  "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/hearth" "$release"

cargo xwin build --manifest-path src-tauri/Cargo.toml --release --locked --target x86_64-pc-windows-msvc
makensis "-DHEARTH_EXE=$CARGO_TARGET_DIR/x86_64-pc-windows-msvc/release/hearth.exe" \
  "-DOUT_FILE=$release/Hearth-Windows-x64-Setup.exe" \
  "-DVERSION=$(node -p 'require("./package.json").version')" scripts/windows-installer.nsi
```

### Source files

- `src/model.js` handles calculations, validation, the Illinois county list and the versioned backup format. `src/app.js` implements the shared interface. `src/desktop.js` coordinates native commands and pending saves.
- `src-tauri/src/main.rs` handles the Tauri window, close requests, native dialogs and allowed public references. `src-tauri/src/store.rs` and `src-tauri/src/schema.sql` implement transactions, version checks and recovery copies. Expense amounts use integer cents. Blank amounts remain distinct from zero.
- `tests/` covers budgeting math, the browser release and the packaged interface's save queue. `src-tauri/src/store_tests.rs` covers reopening databases, conflicts, rollback, recovery and backup retention.
- `npm run build:browser` rebuilds the optional `Hearth.html` from the shared sources. It retains the earlier browser storage format so existing users can export their budgets.

Keep personal backups out of Git. The [Lucide icon license](LUCIDE-LICENSE.txt) is included in the releases.
