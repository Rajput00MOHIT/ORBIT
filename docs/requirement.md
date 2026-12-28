# Warehouse Kinetics → Dark Store Platform — Requirements Specification

| Item | Value |
| --- | --- |
| Document | `requirement.md` |
| Product | Warehouse Kinetics Quick Commerce (WKQC) |
| Source system | Warehouse Kinetics 3PL WMS (`github.com/Rajput00MOHIT/Warehouse-Kinetics`) |
| Version | 1.0 (draft for review) |
| Date | 16 Dec 2026 |
| Status | Draft — open questions in §16 must be closed before Phase 1 build starts |

---

## Table of contents

1. [Executive summary](#1-executive-summary)
2. [Business requirements](#2-business-requirements)
3. [Scope](#3-scope)
4. [Glossary](#4-glossary)
5. [Users, roles and permissions](#5-users-roles-and-permissions)
6. [Current system baseline](#6-current-system-baseline)
7. [Target architecture](#7-target-architecture)
8. [Phase 0 — Platform foundation and Super Admin](#8-phase-0--platform-foundation-and-super-admin)
9. [Phase 1 — Master Data Admin](#9-phase-1--master-data-admin)
10. [Phase 2 — Seller portal](#10-phase-2--seller-portal)
11. [Phase 3 — Dark Store Management System](#11-phase-3--dark-store-management-system)
12. [Phase 4 — Buyer app, buyer dashboard and rider app](#12-phase-4--buyer-app-buyer-dashboard-and-rider-app)
13. [Cross-cutting rules: orders, commission, notifications](#13-cross-cutting-rules)
14. [Non-functional requirements](#14-non-functional-requirements)
15. [Technical changes to the existing codebase](#15-technical-changes-to-the-existing-codebase)
16. [Assumptions, risks and open questions](#16-assumptions-risks-and-open-questions)
17. [Release plan and definition of done](#17-release-plan-and-definition-of-done)
18. [Traceability matrix](#18-traceability-matrix)

### ID conventions

| Prefix | Meaning | Example |
| --- | --- | --- |
| `BR-xx` | Business requirement | BR-03 |
| `FR-P.xx` | Functional requirement, `P` = phase number | FR-1.07 |
| `BRL-P.xx` | Business rule | BRL-3.04 |
| `AC-P.xx` | Acceptance criterion (Given / When / Then) | AC-2.05 |
| `NFR-xx` | Non-functional requirement | NFR-04 |
| `TC-xx` | Technical change | TC-12 |

Priority uses MoSCoW: **M** = Must, **S** = Should, **C** = Could, **W** = Won't (this release).

---

## 1. Executive summary

Warehouse Kinetics is today a multi-tenant **3PL warehouse management system**: one operator stores stock for many clients in large warehouses and ships B2B orders through carriers. This project reshapes it into a **quick-commerce dark store platform** in the model of Blinkit and Zepto:

- The platform runs small, customer-free **dark stores** ("dark houses") in each city.
- Third-party **sellers** register through an invite link, list their products, choose which dark stores they sell in, and deliver stock to those stores themselves.
- Dark store staff **count** each delivery, the system **prints one sticker per unit**, and **suggests the bay/zone** for each product from its category.
- **Buyers** use a small mobile app that shows only the products in stock at the dark store serving their location, and receive orders in 10–30 minutes.
- The dark store sees each order on a live dashboard, picks and packs it, and **assigns a rider** from the same screen.
- The platform earns a **fixed commission per product category**, set in each seller's contract, and pays sellers on a weekly cycle.

About two-thirds of the current codebase is reused: locations, products, inbound, putaway, inventory ledger, picking, packing, dispatch, returns, billing, labels, client portal and the handheld scan app. 3PL-only features (yard, cross-dock, carriers, waves, VAS) are switched off. New modules are added for Super Admin, Master Data, seller onboarding, commerce (buyer catalogue, cart, payments), riders and commission settlement.

Delivery is split into five phases, each shippable and each creating the data the next needs:

| Phase | Name | Ships |
| --- | --- | --- |
| 0 | Foundation + Super Admin | New roles, scoping, audit, settings, Super Admin console, 3PL modules switched off |
| 1 | Master Data Admin | Dark store wizard (zones, bays, storage units), categories + zone map, seller invites, commission contracts |
| 2 | Seller portal | Self-onboarding, catalogue, store listings, ASN + slot booking, stock, sales, payouts |
| 3 | Dark Store Management | Receive + count, N stickers, putaway suggestion, FEFO inventory, order board, pick, pack, rider assignment |
| 4 | Buyer + rider apps | Location-to-store mapping, browse, cart, payment, tracking, buyer dashboard, rider delivery with OTP |

---

## 2. Business requirements

| ID | Business requirement | Priority | Success measure |
| --- | --- | --- | --- |
| BR-01 | Operate a network of dark stores, each modelled exactly as it exists on the floor (zones by temperature, bays, racks, trays, bins). | M | A store with 3 zones, 20 bays and 200 storage units is set up in under 30 minutes. |
| BR-02 | Onboard third-party sellers without platform staff doing data entry. | M | 80% of sellers complete onboarding from the invite link without support. |
| BR-03 | Earn a fixed commission per product category, defined in a versioned contract per seller. | M | 100% of order lines carry a locked commission rate; zero manual commission calculation. |
| BR-04 | Sellers deliver stock to the dark store themselves, with the quantity declared in advance. | M | 90% of deliveries arrive with an ASN; discrepancies recorded on 100% of short / excess lines. |
| BR-05 | Receive stock accurately: manual count assisted by the system, one sticker per unit, location suggested by product category. | M | Receiving 100 units takes under 10 minutes; >= 95% of putaways follow the suggested location. |
| BR-06 | Show buyers only products that are in stock at the dark store serving their location. | M | Zero orders for out-of-stock items (overselling = 0). |
| BR-07 | Fulfil orders within the promised time (10–30 minutes, set per store). | M | >= 90% of orders handed to a rider within 5 minutes of placement; >= 85% delivered on time. |
| BR-08 | Let the dark store assign riders directly from the order dashboard. | M | Rider assigned within 60 seconds of "Packed" for 95% of orders. |
| BR-09 | Pay sellers correctly and on time with transparent statements. | M | Weekly payout run with zero unexplained differences between statement and orders. |
| BR-10 | Give a Super Admin full visibility and governance over the platform without letting them alter seller or buyer data. | M | No API path allows Super Admin to edit seller or buyer records (verified by tests). |
| BR-11 | Reuse the existing Warehouse Kinetics platform to reduce build cost and risk. | S | >= 60% of backend modules reused or extended rather than rewritten. |
| BR-12 | Keep cold-chain integrity for chilled and frozen products. | M | 100% of chilled / frozen receipts have a temperature check; out-of-range stock is quarantined. |
| BR-13 | Reduce wastage from expiry. | S | FEFO enforced on 100% of picks; near-expiry alerts sent N days ahead per category. |

---

## 3. Scope

### 3.1 In scope (this release)

- Web portals: Super Admin, Master Data Admin, Seller portal, Dark Store web app.
- Handheld / tablet app for store floor work (evolution of `scan-web`).
- Buyer mobile app (Android first, iOS second) and buyer account dashboard inside the app.
- Minimal rider app (or rider mode in the store app) for pickup, delivery OTP and COD.
- Seller self-onboarding, catalogue, store listings, ASN, slot booking.
- Dark store creation with zones (ambient / chilled / frozen and others), bays, storage units and generated bin codes.
- Receiving, counting, unit stickers, putaway suggestion, inventory, cycle counts, FEFO.
- Buyer orders, picking, packing, rider assignment, delivery, cancellation, returns.
- Category commission, settlements, payout statements, commission invoices.
- Payment gateway (UPI, cards, net banking, wallets) and Cash on Delivery.

### 3.2 Out of scope (Won't for this release)

- Platform-owned inventory (1P buying and purchase orders).
- Route optimisation, multi-drop delivery planning beyond simple batching.
- Third-party logistics partners and carrier integrations.
- Ads, sponsored listings, loyalty programme, subscriptions.
- Seller-to-store transfers between dark stores (inter-store stock transfer).
- IoT temperature sensors (manual temperature logs only in v1).

---

## 4. Glossary

| Term | Meaning |
| --- | --- |
| Dark store / dark house | Closed fulfilment centre with no walk-in customers, serving a small radius (typically 2–4 km). Stored in the existing `warehouses` table with `warehouse_type = 'dark_store'`. |
| Zone | Temperature or handling area of a store: Ambient (normal), Chilled (cold, 2–8 C), Frozen (freeze, <= -18 C); optional High-value, Hazmat, Bulky, Fresh produce. |
| Bay | Named aisle or section inside a zone, e.g. `CH-B02`. Maps to `locations.level_type = 'aisle'`. |
| Storage unit | Physical holder inside a bay: rack, shelf, tray, bin, crate, pallet, freezer chest, chiller door, hanging rail. |
| Location / bin code | Smallest addressable storage slot, e.g. `BLR01-CH-B02-R3-S2` (store–zone–bay–rack–slot). |
| Seller | Third-party company selling through the platform. Stored in the existing `clients` table. |
| SKU | One sellable product variant of one seller. |
| Store listing | A SKU made available in one dark store, with its store-level price and on/off switch. |
| ASN | Advance Shipping Notice: the seller's declaration of what they will deliver, when. Extends `inbound_orders`. |
| GRN | Goods Received Note: the counted result of an ASN. Extends `receipts`. |
| Putaway | Moving received stock from the receiving area into a storage location. |
| FEFO | First-Expiry-First-Out: pick the batch that expires first. |
| Customer order | The buyer's order. May contain items from several sellers. New table `customer_orders`. |
| Fulfilment order | One existing `outbound_orders` row per seller inside a customer order (see TC-20). |
| Serviceable area | Map polygon and/or pin codes a dark store delivers to. |
| SLA | Promised minutes from order placement to delivery, set per store. |
| MDA | Master Data Admin. |

---

## 5. Users, roles and permissions

### 5.1 Roles

| Role key | Role | Works in | Responsibility |
| --- | --- | --- | --- |
| `super_admin` | Super Admin | Admin web | Creates Master Data Admins; sees everything; approves, suspends and reactivates sellers and buyers; cannot edit seller or buyer data; platform settings. |
| `master_data_admin` | Master Data Admin | Admin web | Creates and maintains dark stores, layout, categories, commission contracts; invites and approves sellers; manages buyer records (view, block). |
| `finance_admin` | Finance Admin (optional) | Admin web | Runs and approves payout cycles, handles disputes. Can be merged into MDA if the team is small. |
| `seller_owner` | Seller Owner | Seller portal | Company profile, products, store selection, ASNs, stock, sales, payouts, seller team. |
| `seller_staff` | Seller Staff | Seller portal | Sub-roles: catalogue manager, inventory manager, finance viewer. |
| `store_manager` | Dark Store Manager | Store web + tablet | Runs one store: staff, inventory, orders, rider assignment, reports. |
| `store_receiver` | Inbound Receiver | Store handheld | Receives deliveries, counts, prints stickers, puts away. |
| `store_picker_packer` | Picker / Packer | Store handheld | Picks and packs orders. |
| `rider` | Rider | Rider app | Picks up and delivers orders, collects COD. |
| `buyer` | Buyer | Buyer app | Browses, orders, pays, tracks, raises issues. |

### 5.2 Role mapping from the current system

| Current role (`packages/contracts/src/common/roles.ts`) | New role | Note |
| --- | --- | --- |
| `warehouse_admin` | `super_admin` | Global access retained. |
| `warehouse_owner` | `super_admin` | Merged. |
| `warehouse_manager` | `store_manager` | Now scoped to one store. |
| `finance_manager` | `finance_admin` | — |
| `operations_supervisor` | `store_manager` | Merged. |
| `inventory_controller` | `store_manager` | Merged. |
| `receiving_operator` | `store_receiver` | — |
| `picking_operator` | `store_picker_packer` | — |
| `viewer` | removed | Read-only users become MDA with read-only flag, if needed. |
| `client_user` | `seller_owner` / `seller_staff` | Client portal becomes seller portal. |
| — | `master_data_admin`, `rider`, `buyer` | New. |

### 5.3 Governance rule (Super Admin)

- **BRL-0.01** Super Admin may view, approve, reject, suspend, reactivate, force a password reset and export data for any seller or buyer.
- **BRL-0.02** Super Admin may not create, update or delete a seller's company details, products, prices, listings, or a buyer's profile, addresses or orders. No UI control and no API endpoint for these actions exists for the `super_admin` role.
- **BRL-0.03** Every governance action requires a reason (min 10 characters) and is written to the audit log with before / after status.

---

## 6. Current system baseline & 7–18 Full Reference

(See full specification provided in session input covering Phases 0–4, cross-cutting rules, NFRs, technical changes TC-01–TC-39, migrations `0065`–`0083`, open questions §16.3, release gates §17, and traceability matrix §18.)
