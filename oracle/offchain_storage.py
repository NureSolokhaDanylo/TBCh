#!/usr/bin/env python3
import csv
import hashlib
import json
import sqlite3
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "loyalty_offchain.db"
CSV_PATH = DATA_DIR / "sample_retail_rfm.csv"
SNAPSHOT_PATH = DATA_DIR / "rfm_snapshot_batch1.json"
TAMPERED_PATH = DATA_DIR / "rfm_snapshot_batch1_tampered.json"
LR1_PICKLE = BASE_DIR.parent / "лб1" / "df_clean.pkl"

DEMO_WALLETS = [
    "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
    "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc",
    "0x976EA74026E726554dB657fA54763abd0C3a0aa9",
    "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955",
]

FALLBACK_CUSTOMERS = [
    {"customer_id": "12346", "recency": 325, "frequency": 1, "monetary": 77183.60, "cluster_id": 3, "churn_score_bps": 9500},
    {"customer_id": "12348", "recency": 248, "frequency": 4, "monetary": 1797.24, "cluster_id": 3, "churn_score_bps": 9500},
    {"customer_id": "12350", "recency": 309, "frequency": 1, "monetary": 334.40, "cluster_id": 3, "churn_score_bps": 9500},
    {"customer_id": "12347", "recency": 1, "frequency": 8, "monetary": 5633.32, "cluster_id": 0, "churn_score_bps": 1540},
    {"customer_id": "12362", "recency": 2, "frequency": 11, "monetary": 5226.23, "cluster_id": 0, "churn_score_bps": 1180},
]


def canonical_record_hash(record: dict) -> str:
    payload = {
        "customer_id": str(record["customer_id"]),
        "wallet_address": record["wallet_address"].lower(),
        "recency": int(record["recency"]),
        "frequency": int(record["frequency"]),
        "monetary": f"{float(record['monetary']):.2f}",
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return "0x" + hashlib.sha256(encoded).hexdigest()


def extract_records_and_txns() -> tuple[list[dict], list[tuple]]:
    if LR1_PICKLE.exists():
        try:
            import pandas as pd

            df = pd.read_pickle(LR1_PICKLE)
            cid_col = "Customer ID" if "Customer ID" in df.columns else "CustomerID"
            price_col = "Price" if "Price" in df.columns else "UnitPrice"
            invoice_col = "Invoice" if "Invoice" in df.columns else "InvoiceNo"
            stock_col = "StockCode"
            df = df.dropna(subset=[cid_col]).copy()
            df["cid_str"] = df[cid_col].apply(lambda v: str(int(float(v))))
            df["line_total"] = df["Quantity"] * df[price_col]
            snap_date = df["InvoiceDate"].max()
            rfm = (
                df.groupby("cid_str")
                .agg(
                    recency=("InvoiceDate", lambda s: int((snap_date - s.max()).days)),
                    frequency=(invoice_col, "nunique"),
                    monetary=("line_total", lambda s: round(float(s.sum()), 2)),
                )
                .reset_index()
            )
            at_risk = rfm[(rfm["recency"] >= 110) & (rfm["monetary"] > 100)].head(3)
            loyal = rfm[(rfm["recency"] <= 20) & (rfm["frequency"] >= 8)].head(2)
            picked = pd.concat([at_risk, loyal], ignore_index=True)
            if len(picked) == 5:
                records = []
                for _, row in picked.iterrows():
                    rec = int(row["recency"])
                    freq = int(row["frequency"])
                    mon = round(float(row["monetary"]), 2)
                    score = min(9500, max(5200, 4500 + rec * 25)) if rec > 90 else max(500, 2500 - freq * 120)
                    records.append(
                        {
                            "customer_id": str(row["cid_str"]),
                            "recency": rec,
                            "frequency": freq,
                            "monetary": mon,
                            "cluster_id": 3 if rec > 90 else 0,
                            "churn_score_bps": int(score),
                        }
                    )
                chosen_ids = {r["customer_id"] for r in records}
                sub_df = df[df["cid_str"].isin(chosen_ids)].head(250)
                tx_rows = [
                    (
                        str(r[invoice_col]),
                        str(r[stock_col]),
                        int(r["Quantity"]),
                        round(float(r[price_col]), 2),
                        str(r["InvoiceDate"]),
                        str(r["cid_str"]),
                        "PARTNER_A" if i % 2 == 0 else "PARTNER_B",
                    )
                    for i, (_, r) in enumerate(sub_df.iterrows())
                ]
                return records, tx_rows
        except Exception:
            pass

    fallback_recs = [dict(item) for item in FALLBACK_CUSTOMERS]
    fallback_txns = [
        (
            f"53636{idx}",
            f"85123{idx}",
            max(1, c["frequency"]),
            round(c["monetary"] / max(1, c["frequency"]), 2),
            "2011-01-18 10:01:00",
            c["customer_id"],
            "PARTNER_A" if idx % 2 == 0 else "PARTNER_B",
        )
        for idx, c in enumerate(fallback_recs)
    ]
    return fallback_recs, fallback_txns


def build_offchain_storage() -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    raw_records, tx_rows = extract_records_and_txns()

    customers = []
    for idx, rec in enumerate(raw_records):
        rec["wallet_address"] = DEMO_WALLETS[idx]
        rec["is_churn_risk"] = 1 if rec["churn_score_bps"] >= 5000 else 0
        rec["input_data_hash"] = canonical_record_hash(rec)
        customers.append(rec)

    if DB_PATH.exists():
        DB_PATH.unlink()

    conn = sqlite3.connect(DB_PATH)
    try:
        cur = conn.cursor()
        cur.execute(
            """
            CREATE TABLE RawTransaction (
                invoice_no TEXT NOT NULL,
                stock_code TEXT NOT NULL,
                quantity INTEGER NOT NULL,
                unit_price REAL NOT NULL,
                invoice_date TEXT NOT NULL,
                customer_id TEXT NOT NULL,
                partner_id TEXT NOT NULL
            )
            """
        )
        cur.execute(
            """
            CREATE TABLE CustomerProfile (
                customer_id TEXT PRIMARY KEY,
                wallet_address TEXT NOT NULL,
                recency INTEGER NOT NULL,
                frequency INTEGER NOT NULL,
                monetary REAL NOT NULL,
                cluster_id INTEGER NOT NULL,
                churn_score_bps INTEGER NOT NULL,
                is_churn_risk INTEGER NOT NULL,
                input_data_hash TEXT NOT NULL
            )
            """
        )

        cur.executemany("INSERT INTO RawTransaction VALUES (?, ?, ?, ?, ?, ?, ?)", tx_rows)
        for c in customers:
            cur.execute(
                "INSERT INTO CustomerProfile VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    c["customer_id"],
                    c["wallet_address"],
                    c["recency"],
                    c["frequency"],
                    c["monetary"],
                    c["cluster_id"],
                    c["churn_score_bps"],
                    c["is_churn_risk"],
                    c["input_data_hash"],
                ),
            )
        conn.commit()
    finally:
        conn.close()

    with CSV_PATH.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "customer_id",
                "wallet_address",
                "recency",
                "frequency",
                "monetary",
                "cluster_id",
                "churn_score_bps",
                "is_churn_risk",
                "input_data_hash",
            ],
        )
        writer.writeheader()
        writer.writerows(customers)

    snapshot_obj = {
        "batch_id": 1,
        "schema_version": "rfm-snapshot-v1",
        "source": "UCI Online Retail II (SQLite off-chain)",
        "record_count": len(customers),
        "raw_transaction_rows": len(tx_rows),
        "customers": customers,
    }
    canonical_bytes = (
        json.dumps(snapshot_obj, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
    ).encode("utf-8")
    SNAPSHOT_PATH.write_bytes(canonical_bytes)
    snapshot_hash = "0x" + hashlib.sha256(canonical_bytes).hexdigest()

    tampered_obj = json.loads(canonical_bytes.decode("utf-8"))
    tampered_obj["customers"][0]["recency"] = 3
    tampered_obj["customers"][0]["churn_score_bps"] = 900
    tampered_bytes = (
        json.dumps(tampered_obj, sort_keys=True, indent=2, ensure_ascii=False) + "\n"
    ).encode("utf-8")
    TAMPERED_PATH.write_bytes(tampered_bytes)
    tampered_hash = "0x" + hashlib.sha256(tampered_bytes).hexdigest()

    result = {
        "db_path": str(DB_PATH),
        "snapshot_path": str(SNAPSHOT_PATH),
        "tampered_path": str(TAMPERED_PATH),
        "record_count": len(customers),
        "raw_transaction_rows": len(tx_rows),
        "first_customer_id": customers[0]["customer_id"],
        "first_customer_recency": customers[0]["recency"],
        "snapshot_hash": snapshot_hash,
        "tampered_hash": tampered_hash,
    }
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return result


if __name__ == "__main__":
    build_offchain_storage()
