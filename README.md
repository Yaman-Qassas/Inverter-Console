# Inverter Console

A clean, fast dashboard for Voltronic inverters (Axpert, MKS, VM and rebrands) that
report through the **WatchPower** app's cloud. It runs entirely in your browser and
talks directly to the WatchPower cloud, so there is no server to set up.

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
- **Controls**: pick an output priority ("Solar, battery, then grid") or a charging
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

Then sign in with the same username and password you use in the WatchPower app, or choose
*Explore with demo data* to look around first.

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
2. Sign in with your WatchPower username and password, and leave *Remember me on this device* ticked.
3. Tap the **⋮** menu (top right) → **Add to Home screen** (or **Install app**) → **Install**.
4. Open it from the new *Inverter* icon. It runs full-screen like an app and opens straight
   to your inverter.

It needs an internet connection (it reads from the WatchPower cloud), and works on mobile
data as well as Wi-Fi.

## Your login

- Your username and password go **only** from your browser to the WatchPower cloud
  (`android.shinemonitor.com`, the same server the app uses). Nothing else receives them.
- The password itself is never stored. The cloud's request signing only needs
  `sha1(password)`, so that hash is all the console keeps.
- **Remember me on this device** keeps the username, the hash and the current cloud session
  in this browser's local storage. Without it they're kept in session storage and
  disappear when you close the tab.
- The hash is enough to sign in to your WatchPower account, so only tick *Remember me* on
  your own devices. *Sign out* (on the Device tab) erases everything.

## How it works

```
browser  ──►  WatchPower / ShineMonitor cloud  ──►  Wi-Fi datalogger  ──►  inverter
```

The cloud allows requests from any website (`Access-Control-Allow-Origin: *`), so the page
calls it directly. Each request is signed the way the WatchPower app signs it:
`sha1(salt + secret + token + action)`. Requests go out one at a time, because the
datalogger can only handle one request at a time.

Files:

- `public/index.html`, `public/styles.css`: the page
- `public/js/app.js`: views (overview, history, controls, device, sign-in)
- `public/js/cloud.js`: the WatchPower cloud client (sign-in, devices, live data, day history, read and write settings)
- `public/js/normalize.js`: turns vendor field names (they differ between datalogger firmwares) into one consistent set of numbers
- `public/js/api.js`: caching, saved login, and switching between your inverter and the demo
- `public/js/demo.js`: a simulated 48 V, 5 kW system
- `public/js/chart.js`: the line charts (zoom, hover, show and hide lines)
- `public/js/grid.js`: grid on/out periods and outage durations from the day's readings
- `public/js/i18n.js`: English and Arabic text, Arabic number grammar, and translations of inverter setting names and values
- `public/js/sha1.js`: SHA-1 for request signing (works on plain `http://` pages too)
- `tools/build.mjs`: bundles everything into `dist/inverter-console.html` (`npm run build`)

## Notes and limits

- **Reading age.** The dashboard shows how long ago the inverter recorded the displayed reading.
  It looks up the datalogger or plant timezone in WatchPower and uses it to interpret local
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
  These preferences are shared in this browser and do not change inverter settings.
  Actual runtime varies with load, solar production and battery health.
- **Settings depend on your inverter.** The list comes from the inverter, so you only see
  settings it supports. Use *Read values from inverter* on the Controls tab to fetch the current values.
- **Untested firmware.** If a number shows as "–", the datalogger probably uses a field name
  that isn't recognised yet. Device → *Everything the inverter reports* lists the raw names;
  add a pattern for it in `public/js/normalize.js`.
- **Unofficial.** This uses the same cloud interface as the WatchPower app, but neither
  Voltronic nor Eybond publishes or supports it, so it could change without notice.
