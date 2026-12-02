# Sample POS exports for test/readers.test.js and test/storedata.test.js (made up store "Casper Smoke & Spirits").
# Run: python3 test/fixtures/make_fixtures.py
import csv, datetime, os, openpyxl
here = os.path.dirname(os.path.abspath(__file__))
items = [  # name, upc, category, price, cost, qty
  ("Tito's Handmade Vodka 750ml", 619947000020, 'Liquor', 24.99, 18.50, 14),
  ("Tito's Handmade Vodka 1.75L", 619947000037, 'Liquor', 39.99, 27.00, 6),
  ("Fireball Cinnamon 50ml", 88004009359, 'Liquor', 1.49, 0.61, 220),
  ("Hennessy VS 750ml", 88110110131, 'Liquor', 44.99, 35.25, 0),
  ("Marlboro Red Box", 28200003843, 'Tobacco', 10.49, 8.90, 60),
  ("Modelo Especial 12pk 12oz", 33544950146, 'Beer', 17.99, 15.70, 12),
  ("Cheap Gin 375ml", 87000111222, 'Liquor', 7.99, 8.40, 9),
]
for i in range(20):
  items.append((f"Test Item {i+1} 750ml", 99000000000 + i, 'Liquor', 19.99, 12.00, 10))

# Clover inventory export (.xlsx): Product Code holds the barcode, stored as a number
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'Items'
ws.append(['Clover ID', 'Name', 'Alternate Name', 'Price', 'Price Type', 'Price Unit', 'Tax Rates', 'Cost', 'Product Code', 'SKU', 'Quantity', 'Hidden', 'Categories'])
for n, u, c, p, co, q in items:
  ws.append([f'CLV{u % 100000}', n, '', p, 'FIXED', '', 'Sales Tax', co, u, '', q, 'No', c])
wb.save(os.path.join(here, 'clover_inventory.xlsx'))

# Square item library (.csv) with a variation name and a location quantity column
with open(os.path.join(here, 'square_items.csv'), 'w', newline='') as f:
  w = csv.writer(f)
  w.writerow(['Token', 'Item Name', 'Variation Name', 'SKU', 'Description', 'Category', 'GTIN', 'Price', 'Current Quantity Main St', 'Default Unit Cost'])
  w.writerow(['TOK1', 'Patron Silver', '750ml', 'PS750', '', 'Tequila', '721733000029', '$49.99', '8', '$37.50'])
  w.writerow(['TOK2', 'Patron Silver', '375ml', 'PS375', '', 'Tequila', '721733000036', '$27.99', '5', '$18.75'])
  w.writerow(['TOK3', 'Lighter', 'Regular', '', '', 'Accessories', '', '$1.99', '40', ''])

# Square "Items detail" sales export: one row per sale line with Date, Qty, Gross, Net and Tax
start = datetime.date(2026, 11, 20)
with open(os.path.join(here, 'square_item_sales.csv'), 'w', newline='') as f:
  w = csv.writer(f)
  w.writerow(['Date', 'Time', 'Time Zone', 'Category', 'Item', 'Qty', 'Price Point Name', 'SKU', 'Modifiers Applied', 'Gross Sales', 'Discounts', 'Net Sales', 'Tax', 'GTIN'])
  for d in range(10):
    day = (start + datetime.timedelta(days=d)).strftime('%m/%d/%Y')
    w.writerow([day, '10:01:00', 'Eastern', 'Liquor', "Tito's Handmade Vodka 750ml", '2', 'Regular', '', '', '$49.98', '$0.00', '$49.98', '$3.50', '619947000020'])
    w.writerow([day, '11:15:00', 'Liquor', 'Liquor', 'Fireball Cinnamon 50ml', '12', 'Regular', '', '', '$17.88', '$0.00', '$17.88', '$1.25', '88004009359'])
    w.writerow([day, '12:30:00', 'Eastern', 'Liquor', 'Cheap Gin 375ml', '1', 'Regular', '', '', '$7.99', '$0.00', '$7.99', '$0.56', '87000111222'])
    w.writerow([day, '13:00:00', 'Eastern', 'Liquor', "Tito's Handmade Vodka 1.75L", '1', 'Regular', '', '', '$39.99', '$8.00', '$31.99', '$2.24', '619947000037'])
    w.writerow([day, '14:00:00', 'Eastern', 'Accessories', 'Mystery Item No Barcode', '1', 'Regular', '', '', '$5.00', '$0.00', '$5.00', '$0.35', ''])

# Modisoft-style daily item sales report: a title and a date above the header, a total row at the bottom
with open(os.path.join(here, 'modisoft_item_sales.csv'), 'w', newline='') as f:
  w = csv.writer(f)
  w.writerow(['Item Sales Report'])
  w.writerow(['Store: Casper Smoke & Spirits', 'Date: 11/29/2026'])
  w.writerow([])
  w.writerow(['UPC', 'Description', 'Department', 'Qty Sold', 'Sales Amount'])
  w.writerow(['028200003843', 'MARLBORO RED BOX', 'CIGARETTES', '14', '146.86'])
  w.writerow(['033544950146', 'MODELO ESP 12PK', 'BEER', '3', '53.97'])
  w.writerow(['', 'Total', '', '17', '200.83'])

# Clover item sales summary: no date inside, date only in the file name
with open(os.path.join(here, 'Clover_Item_Sales_2026-11-28.csv'), 'w', newline='') as f:
  w = csv.writer(f)
  w.writerow(['Name', 'Items Sold', 'Gross Sales', 'Discounts', 'Net Sales'])
  w.writerow(['Hennessy VS 750ml', '2', '$89.98', '$0.00', '$89.98'])
  w.writerow(['Total', '2', '$89.98', '$0.00', '$89.98'])
print('fixtures written')
