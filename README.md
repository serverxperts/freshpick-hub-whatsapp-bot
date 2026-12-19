# FreshPick Hub — WhatsApp Automation Bot & Storefront

A standalone WhatsApp-first ordering bot, mobile mini-storefront, and admin dashboard built for **FreshPick Hub** (Dehydrated Fruits, Vegetable Powders & Fruit Powders), powered by the **WhatsMsg (`whatsmsg.in`) API**.

## Features

- **WhatsApp Automation Bot (`/api/webhook/whatsmsg`)**
  - Replies automatically to greetings (`hi`, `menu`), category queries, budget filters (`under 180`), product searches (`mango`, `beetroot`), offers, and order tracking (`track #PH1042`).
  - Sends product photos with price, offer badge, and direct storefront links via WhatsMsg `send-image` when product images (`JPG`, `PNG`, `WebP`) are uploaded.
  - Sends instant WhatsApp order confirmations and live delivery status updates.
- **Mobile-First WhatsApp Storefront (`/`)**
  - Interactive chat & quick-action buttons (`Browse Menu`, `View Offers`, `Track My Order`).
  - Swipeable category bar, product detail customization (`100g`, `250g`, `500g`, `1kg` pack weights + packaging add-ons), cart, and checkout with interactive delivery pin picker.
  - **Blinkit-Style Live Order Tracking Map** using Leaflet + OpenStreetMap + OSRM road routing with a live moving delivery scooter and ETA badge.
- **Admin Dashboard (`/admin`)**
  - Real-time bento overview (live revenue chart across `Week | Month | Year`, active orders, fulfillment completion, and bot activity).
  - **Orders & Live Tracking:** Update order statuses with 1-click WhatsApp notifications and adjust live rider progress (`0%–100%`).
  - **Catalog & Categories:** Add, edit, and delete categories and products, upload product images (`800×500 px`), and configure per-pack prices (`100g`–`1kg`).
  - **Settings & Bot Simulator:** Configure WhatsMsg API credentials, store GPS coordinates, default pack multipliers, packaging add-ons, delivery fees, and test bot replies.

## Quick Start

```bash
npm install
cp .env.example .env
npm start
```

- **Customer Storefront:** `http://localhost:4100`
- **Admin Dashboard:** `http://localhost:4100/admin` (default PIN: `1234`, configurable via `ADMIN_PIN` in `.env`)

## Connecting WhatsMsg (`whatsmsg.in`)

1. Open `/admin` → **Settings & API** and enter your `WhatsMsg Base URL` (`https://whatsmsg.in`), `Session ID` (name or UUID), and `API Key` (`x-api-key`).
2. Set `Public Store URL` to your live HTTPS domain.
3. In your `whatsmsg.in/portal` → **Webhooks**, add `https://<your-domain>/api/webhook/whatsmsg` and enable the `message.received` event.

## Author

**Rohan Kumar**
