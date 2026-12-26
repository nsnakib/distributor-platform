"""Adds demo catalogue data to the local `demo` tenant through the public API.
Usage: python3 demo-video/seed_demo_data.py   (backend on :8080, staff app dev server on :5173).
Safe to run once on a fresh demo tenant; a second run reports duplicates and stops."""
import json, urllib.request, urllib.error, uuid

BASE = "http://demo.app.localhost:5173/api/v1"
ORIGIN = "http://demo.app.localhost:5173"


def call(method, path, body=None, token=None, if_match=None):
    req = urllib.request.Request(BASE + path, method=method,
                                 data=None if body is None else json.dumps(body).encode())
    req.add_header("Origin", ORIGIN)
    req.add_header("Content-Type", "application/json")
    req.add_header("Idempotency-Key", str(uuid.uuid4()))
    if token:
        req.add_header("Authorization", "Bearer " + token)
    if if_match:
        req.add_header("If-Match", if_match)
    try:
        with urllib.request.urlopen(req) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path} -> {e.code} {e.read().decode()[:400]}")


token = call("POST", "/auth/login", {"email": "owner@demo.local", "password": "demo-owner-password"})["accessToken"]
T = lambda m, p, b=None: call(m, p, b, token)

T("POST", "/tax-rates", {"categoryCode": "STD", "name": "VAT 15%", "rateBps": 1500})
cats = {}
for code, name in [("BEV", "Beverages"), ("SNK", "Snacks"), ("STP", "Staples")]:
    cats[code] = T("POST", "/categories", {"code": code, "name": name})["id"]

# sku, name, category, price per piece (BDT, minor units = poisha), pieces per case
products = [
    ("COLA-250", "Cola 250 ml", "BEV", 2500),
    ("ORNG-250", "Orange drink 250 ml", "BEV", 2500),
    ("WATR-500", "Drinking water 500 ml", "BEV", 1500),
    ("CHIP-50", "Potato chips 50 g", "SNK", 2000),
    ("BISC-100", "Biscuits 100 g", "SNK", 3000),
    ("RICE-1K", "Rice 1 kg", "STP", 9000),
    ("OIL-1L", "Soybean oil 1 L", "STP", 17500),
    ("SALT-1K", "Salt 1 kg", "STP", 4500),
]
pl = T("POST", "/price-lists", {"code": "RETAIL", "name": "Retail prices", "isDefault": True})["id"]
items, receipt = [], []
for sku, name, cat, piece_price in products:
    pid = T("POST", "/products", {"sku": sku, "name": name, "categoryId": cats[cat],
                                  "baseUnit": "PCS", "taxCategory": "STD"})["id"]
    T("POST", f"/products/{pid}/units", {"unitName": "CASE", "factorToBase": 24})
    units = T("GET", f"/products/{pid}/units")
    rows = units.get("items") or units.get("data") or units
    by = {u["unitName"]: u["id"] for u in rows}
    items.append({"productId": pid, "unitId": by["PCS"], "priceMinor": piece_price})
    items.append({"productId": pid, "unitId": by["CASE"], "priceMinor": piece_price * 24 * 95 // 100})
    receipt.append({"productId": pid, "unitId": by["CASE"], "quantity": 60})
T("PUT", f"/price-lists/{pl}/items", {"items": items})

wh = T("GET", "/warehouses")
wh = (wh.get("items") or wh.get("data"))[0]["id"]
T("POST", "/stock/receipts", {"warehouseId": wh, "supplierRef": "OPENING-DEMO", "lines": receipt})

retailers = T("GET", "/retailers")
ret = (retailers.get("items") or retailers.get("data"))[0]
one = urllib.request.Request(BASE + f"/retailers/{ret['id']}", headers={"Origin": ORIGIN, "Authorization": "Bearer " + token})
with urllib.request.urlopen(one) as r:
    etag = r.headers["ETag"]
call("PUT", f"/retailers/{ret['id']}/credit", {"creditLimitMinor": 50000000, "priceListId": pl}, token, etag)
print("seeded:", len(products), "products, price list", pl, "stock received, retailer", ret["name"])
