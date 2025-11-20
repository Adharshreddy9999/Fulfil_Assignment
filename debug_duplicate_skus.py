import csv
import sys

def normalize_sku(sku):
    return sku.strip().lower() if sku else None

def find_duplicate_skus(csv_path):
    seen = set()
    dups = set()
    with open(csv_path, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        for row in reader:
            sku_raw = row.get('sku') or row.get('SKU') or row.get('Sku')
            if not sku_raw:
                continue
            norm = normalize_sku(sku_raw)
            if norm in seen:
                dups.add(norm)
            else:
                seen.add(norm)
    return dups

if __name__ == '__main__':
    if len(sys.argv) < 2:
        print('Usage: python debug_duplicate_skus.py <csv_path>')  # Removed comment
        sys.exit(1)
    dups = find_duplicate_skus(sys.argv[1])
    if dups:
        print(f"Duplicate normalized SKUs found: {len(dups)}")
        for sku in list(dups)[:20]:
            print(sku)
        if len(dups) > 20:
            print(f"...and {len(dups)-20} more.")
    else:
        print("No duplicate normalized SKUs found.")
