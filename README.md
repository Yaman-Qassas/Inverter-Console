# Inverter Console

Monitor **WatchPower** and **CHISAGE ESS S-Boost** inverters from one dashboard.
The console runs in your browser and connects directly to each provider. No server setup is needed.

- **Multiple accounts and inverters** — use the arrow beside the inverter name to switch
  accounts or devices. The console shows one inverter at a time and remembers your last choice.
- **S-Boost (experimental)** — monitor CHISAGE ESS inverters on the Asia or Europe server.
  Live readings and history depend on the model and the cloud data available.
  This integration is read-only and still needs verification with a real account.
- **Live overview**: one sentence tells you what's happening ("Solar and battery are
  sharing the load"). A live wiring diagram shows power moving between solar, grid,
  battery and home, and the pulses speed up as the power increases.
- **Grid outages**: see whether the grid is on or out, how long it has been in that state
  ("Grid is out for 42 min, since 13:05"), total on and out time today, a 24-hour timeline,
  and a list of every outage. Tap *Show on chart* to zoom the power chart to an outage. The
  History tab shows the same for any past day. When the grid drops, a banner shows how long
  it has been out and the battery time left.
- **Today so far**: energy from solar, home use, energy from the grid and the
  self-powered share, plus power and battery charts with a synced hover readout.
- **Readable charts**: drag across a chart (or swipe sideways on a phone) to zoom into that
  time range, or use the quick ranges (Last 3 h, 06–12, …). Double-click or *Show whole day*
  resets. Tap Solar, Home, Grid or Battery above the chart to show or hide that line, and
  the scale adjusts to what's left. Your choice is remembered. Tab to a chart and use
  the arrow keys to inspect readings.
- In **History**, browse any day, view a table or download a CSV. Choose **Week** or **Month**
  for solar generation, estimated grid energy and outage hours.
  Coverage indicates the share of the period with readings for each total.
- In **History → Outages**, browse the weekly or monthly outage log. Each outage links to the source day.
- Use **Customize overview** or **Customize history** to rearrange or hide sections. The daily history
  offers separate visibility controls for battery charge and voltage charts. Each view saves its layout in this browser.
- **WatchPower controls**: pick an output priority ("Solar, battery, then grid") or a charging
  mode. Each option is explained in plain words, and every change asks you to confirm
  and reports what the inverter says back. All other settings the inverter exposes
  are listed in groups and can be searched.
- **Sign in once**: tick *Remember me on this device* and the console opens straight to
  your inverter next time.
- **English and Arabic**: switch language with the **ع / EN** button at the top. Arabic uses a
  right-to-left layout with natural phrasing, including inverter setting names and statuses.
  Charts and the power diagram keep time and layout left to right.
- **12-hour or 24-hour time**: choose under Device → Preferences → *Time format*. It starts with
  your phone's own setting.
- **Light and dark mode**: switch with the sun/moon button at the top, or choose *Match device*
  under Device → Preferences.
- On phones, the tabs sit just below the inverter name. Dark mode and home screen shortcuts are available.

## Use it

Pick whichever suits you:

1. **Open one file.** Double-click `dist/inverter-console.html`. It's fully self-contained.
2. **Host it** so it works on your phone from anywhere: upload the `public/` folder (or just
   the single file) to any static host, such as GitHub Pages, Netlify or Cloudflare Pages.
   Use an `https://` address.
3. **Run it locally** with Node.js 18+: `npm start`, then open http://localhost:8080.

Choose *Explore with demo data* to look around, or sign in with your monitoring app.

## Add and switch inverters

1. Select **WatchPower** or **S-Boost · CHISAGE ESS** under **Monitoring app**. For S-Boost,
   choose the same region as in the app. The console never tries your credentials in another region.
2. Sign in with that app's account. All inverters returned by the provider appear in the
   switcher. Register new hardware with the provider first, then reload the console.
3. Select the arrow beside the inverter name and choose **Add account** to connect another
   login. This also works with two accounts from the same provider.
4. Use the arrow or **Device → Switch inverter** to choose an inverter by account and serial
   number. Only the current inverter is polled. The dashboard keeps readings, battery capacity,
   reserve and clock corrections separate. Display preferences and layouts are shared.
5. **Device → Sign out** removes the active account and all its inverters from this browser.
   Other accounts remain available. Repeat for each account you want to remove.

Existing saved WatchPower logins upgrade automatically. If a saved serial is no longer on
the account, choose an available device in the switcher.

## Host it on GitHub Pages

This gives you a permanent `https://` address that works on your phone from anywhere.
The repository includes a workflow (`.github/workflows/pages.yml`) that tests the app on
pull requests to `main` and publishes `public/` after the test passes on `main`.

1. On GitHub, create a new repository, for example `inverter-console`. Make it **Public**:
   GitHub Pages on a free account only works for public repositories. That's safe here,
   because the code contains no logins. You type yours into the page, and it stays in your browser.
2. Upload this project to it. Either drag the files into the repository page
   (*Add file → Upload files*; include the hidden `.github` folder), or from a terminal:
   ```bash
   git init -b main
   git add .
   git commit -m "Inverter Console"
   git remote add origin https://github.com/YOUR-NAME/inverter-console.git
   git push -u origin main
   ```
3. In the repository, open **Settings → Pages**, and under *Build and deployment → Source*
   choose **GitHub Actions**.
4. Open the **Actions** tab and wait for *Deploy to GitHub Pages* to finish (about a minute).
   If it ran before step 3 and failed, click it and choose *Re-run all jobs*.
5. Your console is live at `https://YOUR-NAME.github.io/inverter-console/`.
   On your phone, open it, sign in with *Remember me* ticked, then use
   *Add to Home Screen* to get an app icon.

To update it later, push or merge your changes to `main`.

The Pages smoke test opens the console in Chromium, enters demo mode, and checks the
History table and CSV download. It uses Node.js 24 in CI and runs without a WatchPower
account. To run it locally with Node.js 20 or later, start the app with `npm start`. In a
second terminal, run `npm ci`, `npx playwright install --only-shell chromium`, and
`npm run test:pages`.

## Use it on Android

1. Open **Chrome** on your phone and go to `https://YOUR-NAME.github.io/inverter-console/`.
2. Sign in with your monitoring account and leave *Remember me on this device* ticked.
3. Tap the **⋮** menu (top right) → **Add to Home screen** (or **Install app**) → **Install**.
4. Open it from the new *Inverter* icon. It runs full-screen like an app and opens straight
   to your inverter.

Both providers require an internet connection via mobile data or Wi-Fi.

## Your login

- Each login has its own **Remember me on this device** choice. Remembered logins use local
  storage. Other logins use session storage and last until you close the tab.
- **WatchPower** uses signed requests to `android.shinemonitor.com` by default. The console
  saves the SHA-1 password hash and cloud session. Only use a custom address you trust.
- **S-Boost** sends the password over HTTPS to the selected Inteless server during sign-in.
  The console stores access and refresh tokens. If the session can no longer be renewed,
  sign in again. It never saves the S-Boost password.
- Tokens and WatchPower hashes can grant account access. Only remember accounts on private
  devices and host the console on an origin you trust.

## How it works

WatchPower uses the ShineMonitor cloud for Voltronic inverters (Axpert, MKS, VM and
rebrands). It signs requests with `sha1(salt + secret + token + action)` and queues them
because the datalogger handles one request at a time.

The [S-Boost Android listing](https://play.google.com/store/apps/details?id=com.elinter.app.sboost)
links to the [CHISAGE portal](https://chisagesbt.com/). Its
[public configuration](https://pv.inteless.com/anonymous/config/info?domainUrl=sboost.inteless.com)
identifies the `s-boost` client and the [regional endpoints](https://pv.inteless.com/anonymous/area/list)
for Asia (`pv.inteless.com`) and Europe (`euapi.inteless.com`). The client discovers plants
and their inverters, then requests live and historical data by inverter serial. It does
not substitute plant totals. Only the sign-in and token renewal calls use POST.

Browser preflight checks succeeded for both S-Boost regions. Automated tests use simulated
cloud responses. On first use, compare solar, load, battery direction, grid import/export
and chart times against S-Boost. Missing series may leave gaps. The grid voltage and PV
voltage displays use the first reported phase and PV string respectively. Historical
grid energy counts positive power as imports. Outages require a voltage history.

### Other inverter apps

[Elinter PV Pro](https://github.com/DrScaer-pixel/elinter-pvpro-ha) is a candidate for
a separate adapter. Its European service uses similar telemetry but a different sign-in
flow. For local monitoring, [CHISAGE JUP over Modbus](https://github.com/SipT1k/chisage-jup-esphome)
uses a separate RS485 gateway. Neither connection is included in the console.

### Files

- `public/index.html`, `public/styles.css`: the page
- `public/js/app.js`: views (overview, history, controls, device, sign-in)
- `public/js/cloud.js`: the WatchPower cloud client (sign-in, devices, live data, day history, read and write settings)
- `public/js/normalize.js`: turns vendor field names (they differ between datalogger firmwares) into one consistent set of numbers
- `public/js/accounts.js`: account storage, last selection and per-inverter preferences
- `public/js/api.js`: provider selection and per-account data caches
- `public/js/sboost.js`: read-only S-Boost client and conversion to dashboard readings
- `public/js/demo.js`: a simulated 48 V, 5 kW system
- `public/js/chart.js`: the line charts (zoom, hover, show and hide lines)
- `public/js/grid.js`: grid on/out periods and outage durations from the day's readings
- `public/js/i18n.js`: English and Arabic text, Arabic number grammar, and translations of inverter setting names and values
- `public/js/sha1.js`: SHA-1 for request signing (works on plain `http://` pages too)
- `tools/build.mjs`: bundles everything into `dist/inverter-console.html` (`npm run build`)

## Notes and limits

- **Reading age.** The dashboard shows how long ago the inverter recorded the displayed reading.
  For WatchPower, it looks up the datalogger or plant timezone in WatchPower and uses it to interpret local
  timestamps. If a timestamp looks shifted, the dashboard can estimate a correction using the
  WatchPower offset and reporting status or by comparing three consecutive inverter timestamps
  with when those readings appeared in the browser. Until the age can be verified or estimated,
  the dashboard shows when the browser first saw the reading. An optional
  override is available in **Device → Preferences → Advanced clock settings**. A value of `0`
  enables automatic handling.
  The console separately warns when it has observed no new readings for 20 minutes.
- **Watts or kilowatts.** Power is shown in watts (3,780 W) by default; switch to kilowatts on the Device tab.
- **Data arrives every few minutes.** The datalogger uploads about every 5 minutes, so the
  dashboard can't be more current than that.
- **Grid outages come from grid voltage.** The grid counts as out when the inverter reads
  under 90 V. Times have a precision of about 5 minutes, the datalogger's upload interval. If
  the datalogger stops sending, that time is shown as *No data* rather than guessed.
- **Grid power is estimated.** Most Voltronic dataloggers don't report grid input power.
  The console works it out as home load plus battery charging minus solar, and labels it as estimated.
- **Battery time** uses the latest battery power, charge level and capacity. Select *Add battery size*
  in Overview to preview the energy available above your chosen reserve (initially 10%).
  During discharge, the time estimate runs to that reserve. During charging, it runs to full.
  These preferences apply to the selected inverter and do not change inverter settings.
  Actual runtime varies with load, solar production and battery health.
- **WatchPower settings depend on your inverter.** The list comes from the inverter, so you only see
  settings it supports. Use *Read values from inverter* on the Controls tab to fetch the current values.
- **Untested WatchPower firmware.** If a number shows as "–", the datalogger probably uses a field name
  that isn't recognised yet. Device → *Everything the inverter reports* lists the raw names;
  add a pattern for it in `public/js/normalize.js`.
- **Unofficial.** Both cloud interfaces may change without notice. Other monitoring apps
  may require a different login flow, API, or data mapping even when they use similar hardware.
