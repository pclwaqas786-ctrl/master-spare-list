# Master Spare List — RM Electrical (Naveena Group)

A beautiful, fast, read-only web dashboard for the Naveena Steel Rolling Mill
electrical spare parts master list. It replaces the hard-to-read Google Sheet
view with search, filters, stock levels and PR status — on desktop and phone.

**Live site:** https://pclwaqas786-ctrl.github.io/master-spare-list/

## What it shows

- **Chart of Inventory** (the master list, ~5,527 distinct items) with:
  - Item description, item code (click to copy), category, on-hand quantity
    with a stock bar, all store locators, and PR status badge.
  - Summary cards: Total, In stock (5+), Low stock (1–4), Out of stock (0),
    PR Needed, PR Done, PR Pending — click a card to filter.
  - Search (description + item code), filters by category, equipment area,
    PR status and stock level; sortable columns; 50 rows per page.
- **Live data, read-only.** The page reads the public Google Sheet
  ("Master Spare List RM-Elec") and the PR sheet ("_PR Status of Electrical 6")
  through the Google Visualization (gviz) JSONP endpoint. It never writes to
  either sheet. If the live fetch fails, it falls back to the bundled
  `chart-snapshot.json` (cleaned Chart, 2 Dec 2026) and says so on the page.

## How the numbers are worked out

- **Dedupe:** the Chart lists the same item code once per store location.
  Rows with the same item code are merged — quantities summed, locators joined
  with "; " — so the quantity shown is the true total across all locations.
- **Category** is computed from the description (Refractory / Raw Material /
  Electrical / Mechanical / General).
- **PR status:** quantity 5 or more = *Stock OK*. Below 5, the item code is
  looked up in the PR sheet: "Approved & Received" (or the misspelled
  "Approved & Recieved") = *PR Done*; "Approved & Pending" = *PR Pending*;
  otherwise *PR Needed*.
- **Equipment area** filter is built live from the 27 equipment tabs (each
  tab's item-code column), loaded in the background after the main list.

## Files

| File | What it is |
|---|---|
| `index.html` | The dashboard page |
| `styles.css` | Naveena navy `#2D3949` + gold styling |
| `app.js` | All logic — gviz JSONP, dedupe, PR status, filters, pagination |
| `chart-snapshot.json` | Cached copy of the cleaned Chart (fallback if live fetch fails) |
| `tab-membership.json` | Which item codes belong to which equipment tab (precomputed from the live sheet; the filter loads instantly, then a live refresh updates it) |
| `Chart_of_Inventory_CLEANED_02Dec2026.xlsx` | Cleaned Chart — also the daily paste source for the store's Chart |
| `README.md` | This file |

No build step, no backend, no secrets. Plain static files served by GitHub Pages.

## Connecting a .dev domain (later)

1. In the domain registrar, add a **CNAME** record:
   - Host/Name: `@` (or `www`) → `pclwaqas786-ctrl.github.io`
   - (For an apex/root domain some registrars need an A record to GitHub
     Pages IPs instead — see GitHub's custom-domain docs.)
2. In this repo: **Settings → Pages → Custom domain**, enter the `.dev`
   domain and save. GitHub will issue a free HTTPS certificate (takes a few
   minutes; "Enforce HTTPS" appears once it is ready).
3. Wait for DNS to propagate, then open `https://yourdomain.dev`.

Nothing in the Google Sheet changes — the site keeps reading it live, and the
`.dev` domain is only a prettier address for the same Pages site.

## Daily Chart update (for the store paste)

The store sends the Chart every day and it is pasted into the sheet. Paste
from `Chart_of_Inventory_CLEANED_02Dec2026.xlsx` (duplicates already merged,
Category column included) instead of the raw store file, so duplicates do not
come back. The live dashboard picks the new numbers up automatically.
