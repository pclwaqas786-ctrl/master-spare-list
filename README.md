# Master Spare List — RM Electrical (Naveena Group)

A beautiful, fast, read-only web dashboard for the Naveena Steel Rolling Mill
electrical spare parts master list. It replaces the hard-to-read Google Sheet
view with search, filters, stock levels and PR status — on desktop and phone.

**Live site:** https://pclwaqas786-ctrl.github.io/master-spare-list/

## What it shows

- **The 25 equipment tabs** of the Master Spare List (all tabs except
  "Chart of Inventory"), 1,897 rows / 1,540 distinct item codes, with:
  - Item description, item code (click to copy), equipment area, on-hand
    quantity with a stock bar, store locator, and PR status badge.
  - Summary cards: Total, In stock (5+), Low stock (1–4), Out of stock (0),
    PR Needed, PR Done, PR Pending — click a card to filter.
  - Search (description + item code), filters by equipment area,
    PR status and stock level; sortable columns; 50 rows per page.
- **Live data, read-only.** The page reads the public Google Sheet
  ("Master Spare List RM-Elec") and the PR sheet ("_PR Status of Electrical 6")
  through the Google Visualization (gviz) JSONP endpoint. It never writes to
  either sheet. If the live fetch fails, it falls back to the bundled
  `equipment-snapshot.json` (equipment tabs, 2 Dec 2026) and says so on the page.
- **Only electrical items.** The Chart of Inventory is the store's mixed
  inventory (it also holds refractory, raw material and mechanical items), so
  it is NOT the item list — it is only used as the source for on-hand quantity
  and locator. The item list is the equipment tabs themselves.

## How the numbers are worked out

- **Quantity / locator** come from the Chart of Inventory (the store's master
  list, source of truth), summed across duplicate codes so the quantity shown
  is the true total across all locations.
- **PR status:** quantity 5 or more = *Stock OK*. Below 5, the item code is
  looked up in the PR sheet: "Approved & Received" (or the misspelled
  "Approved & Recieved") = *PR Done*; "Approved & Pending" = *PR Pending*;
  otherwise *PR Needed*. (The original sheet's own PR Status column is
  unreliable, so the site recomputes it from the PR sheet.)
- **Equipment area** is the tab the item belongs to. An item code in more
  than one tab gets one row per tab.

## Files

| File | What it is |
|---|---|
| `index.html` | The dashboard page |
| `styles.css` | Naveena navy `#2D3949` + gold styling |
| `app.js` | All logic — gviz JSONP, PR status, filters, pagination |
| `equipment-snapshot.json` | Cached copy of the equipment tabs (fallback if live fetch fails) |
| `Chart_of_Inventory_CLEANED_02Dec2026.xlsx` | Cleaned Chart — REFERENCE / EXPORT ONLY, not a paste source |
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

The store sends the Chart every day and it is pasted into the sheet's Chart of
Inventory tab as usual — **keep pasting the store update exactly as before**.
`Chart_of_Inventory_CLEANED_02Dec2026.xlsx` is REFERENCE / EXPORT ONLY: do NOT
paste it into the sheet (it is a snapshot — pasting it would wipe the store's
daily updates). The site dedupes automatically, so duplicates in the store's
daily paste are fine. The live dashboard picks the new numbers up automatically.
