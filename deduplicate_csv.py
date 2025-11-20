import csv
import sys

def normalize_sku(sku):
    return sku.strip().lower() if sku else None

def deduplicate_csv(input_path, output_path):
    deduped = {}
    with open(input_path, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        for row in reader:
            sku_raw = row.get('sku') or row.get('SKU') or row.get('Sku')
            if not sku_raw:
                continue
            norm = normalize_sku(sku_raw)
            if norm:
                deduped[norm] = row 
    with open(output_path, 'w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in deduped.values():
            writer.writerow(row)

if __name__ == '__main__':
    if len(sys.argv) < 3:
        print('Usage: python deduplicate_csv.py <input_csv> <output_csv>')
        sys.exit(1)
    deduplicate_csv(sys.argv[1], sys.argv[2])
    print(f'Deduplicated CSV written to {sys.argv[2]}')
