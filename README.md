<div align="center">

# FreshPick Hub — WhatsApp Automation Bot & Storefront

**A WhatsApp-first e-commerce storefront, smart GPS checkout, live order tracker, and Admin Control Center for natural food & local delivery brands.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-freshpickhub.in-16A34A?style=for-the-badge)](https://freshpickhub.in)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](./LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org)
[![Powered by WhatsMsg](https://img.shields.io/badge/WhatsApp%20API-WhatsMsg-00A884?style=for-the-badge)](https://whatsmsg.in)

<a href="https://www.producthunt.com/products/freshpick-hub?embed=true&amp;utm_source=badge-featured&amp;utm_medium=badge&amp;utm_campaign=badge-freshpick-hub" target="_blank" rel="noopener noreferrer"><img alt="FreshPick Hub - Open-source WhatsApp storefront &amp; live order tracker | Product Hunt" width="250" height="54" src="https://api.producthunt.com/widgets/embed-image/v1/featured.svg?post_id=1371247&amp;theme=light&amp;t=1797686771371"></a>

[Live Storefront](https://freshpickhub.in) · [Admin Demo](https://freshpickhub.in/admin) · [Report Bug](https://github.com/serverxperts/freshpick-hub-whatsapp-bot/issues) · [Connect on LinkedIn](https://www.linkedin.com/in/rohansingh62)

</div>

---

## Overview

**FreshPick Hub** lets local D2C food brands and stores accept orders directly through WhatsApp without paying 25–30% aggregator commissions. Customers can search products right inside WhatsApp chat, open the mobile storefront link inside WhatsApp's in-app browser, pin their delivery location with automatic address lookup and 5 km store radius enforcement, and track their delivery rider on a live Leaflet map.

---

## Key Features

### 1. Smart WhatsApp Automation Bot (`/api/webhook/whatsmsg`)
- **Conversational Search & Filtering:** Automatically responds to greetings (`hi`, `menu`), category names, budget queries (`under 180`), product keywords (`mango`, `beetroot`), offers, and order tracking (`track #PH1042`).
- **Rich Media Product Replies:** Sends product images with pricing, discount tags, and deep-linked storefront URLs via WhatsMsg `send-image`.
- **Automated Lifecycle Alerts:** Sends instant WhatsApp order confirmations and live status updates (`Confirmed`, `Packing`, `Out for Delivery`, `Delivered`) to both customers and the store admin.

### 2. Mobile-First WhatsApp Storefront (`/`)
- **Chat + Storefront Hybrid UX:** Quick-action buttons (`Browse Menu`, `View Offers`, `Track My Order`), swipeable category pills, popular product highlights, and browser back-button history support.
- **Server-Verified Pricing:** Customizable pack weights (`100g`, `250g`, `500g`, `1kg`) and packaging add-ons (`Zip-Lock Stand Pouch`, `Glass Jar`, `Gift Box`) verified server-side on order creation.
- **One-Tap GPS & 5 km Delivery Zone:**
  - **Use My Location** (plus map pin drag/click) calls `GET /api/reverse-geocode` (OpenStreetMap Nominatim proxy) to auto-fill the delivery address.
  - Enforces configurable **store radius** (default `5 km` via Haversine distance) on both the Leaflet map and `POST /api/orders`.
- **Configurable Scheduled Delivery:** Dynamically computes upcoming delivery dates (default: **Saturday & Sunday** in IST) and displays them on Checkout, Order Confirmation, Live Tracking, and WhatsApp alerts.
- **Live Order Tracking:** Leaflet + OpenStreetMap + OSRM road routing with an animated delivery rider marker and real-time ETA.

### 3. Admin Control Center (`/admin`)
- **Bento Overview:** Real-time revenue analytics (`Week | Month | Year`), order fulfillment ring, and global `Ctrl+K` / `⌘K` command search dropdown for orders and products.
- **Orders & Rider Control:** 1-click status updates with WhatsApp notifications and live rider progress slider (`0%–100%`).
- **Catalog & Categories:** Create, edit, and delete products and categories, upload local product images (`800×500 px`), and customize per-pack pricing.
- **Store & Delivery Rules:** Configure WhatsMsg credentials, store GPS coordinates, **Max Delivery Range (km)**, **Delivery Days (Mon–Sun)**, pack weight multipliers, packaging add-ons, and test bot replies in the built-in simulator.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Backend** | Node.js, Express (`^4.21.1`), File-backed JSON store (`DATA_DIR` persistence) |
| **Frontend** | Vanilla HTML5, CSS3, ES6+ JavaScript, Leaflet.js |
| **Maps & Geocoding** | OpenStreetMap Tiles, OSRM Routing, Nominatim Reverse Geocoding |
| **Messaging** | [WhatsMsg API](https://whatsmsg.in) (`send-text`, `send-image`, webhooks) |

---

## Quick Start (Run & Test in 60 Seconds)

```bash
git clone https://github.com/serverxperts/freshpick-hub-whatsapp-bot.git
cd freshpick-hub-whatsapp-bot
npm install
cp .env.example .env
npm start
```

- **Customer Storefront:** `http://localhost:4100`
- **Admin Dashboard:** `http://localhost:4100/admin` *(default PIN: `1234`, configurable via `ADMIN_PIN` in `.env`)*

### Quick Developer Test Prompts
1. In the storefront chat bar, try typing **`mango`**, **`under 180`**, or **`track`**.
2. Add an item to cart → Proceed to Checkout → click **Use My Location** or drag the map pin outside the dashed green **5 km** circle to test client + server radius validation.
3. Open `/admin` → **Settings** to change **Delivery Days** or **Max Delivery Range (km)**.

---

## Environment Variables (`.env`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP server port | `4100` |
| `ADMIN_PIN` | Admin dashboard login PIN | `1234` |
| `PUBLIC_URL` | Public HTTPS domain for storefront & tracking links | `http://localhost:4100` |
| `WHATSMSG_BASE_URL` | WhatsMsg API base URL | `https://whatsmsg.in` |
| `WHATSMSG_SESSION_ID` | WhatsMsg device session ID or UUID | `""` |
| `WHATSMSG_API_KEY` | WhatsMsg `x-api-key` secret | `""` |
| `ADMIN_WHATSAPP_NUMBER` | Admin WhatsApp number for new order alerts | `""` |
| `DATA_DIR` | Persistent directory for `store.json` & uploads | `./data` |

---

## Connecting WhatsMsg (`whatsmsg.in`)

1. Open `/admin` → **Settings & API** and enter your `WhatsMsg Base URL` (`https://whatsmsg.in`), `Session ID`, and `API Key` (`x-api-key`).
2. Set `Public Store URL` to your live HTTPS domain (e.g., `https://freshpickhub.in`).
3. In your `whatsmsg.in/portal` → **Webhooks**, add `https://<your-domain>/api/webhook/whatsmsg` and enable the `message.received` event.

---

## Contributors

<table>
  <tr>
    <td align="center">
      <strong>Rohan Kumar</strong><br />
      <sub>Creator &amp; Lead Maintainer</sub><br />
      <a href="https://www.linkedin.com/in/rohansingh62">LinkedIn</a> · <a href="https://github.com/serverxperts">GitHub</a>
    </td>
  </tr>
</table>

Contributions, issues, and feature requests are welcome! Feel free to open a pull request or reach out on [LinkedIn](https://www.linkedin.com/in/rohansingh62).

---

## License

This project is licensed under the **MIT License** — see the [LICENSE](./LICENSE) file for details.
