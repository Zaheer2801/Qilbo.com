// Reading item lists and sales reports from other POS systems (fixtures made by test/fixtures/make_fixtures.py).
import fs from 'fs';
import assert from 'assert';
import { readTable, readItems, readSales, looksLike, mapColumns, cleanUpc, toYmd, num, periodFromName, detectPos } from '../src/readers.js';

const fx = (n) => new Uint8Array(fs.readFileSync(new URL('./fixtures/' + n, import.meta.url)));

// values
assert.equal(num('$1,234.50'), 1234.5);
assert.equal(num('(12.00)'), -12);
assert.equal(num('12,50'), 12.5);
assert.equal(num(''), null);
assert.equal(cleanUpc('6.19947E+11'), '619947000000');
assert.equal(cleanUpc('028200003843'), '028200003843');
assert.equal(cleanUpc('88004009359.0'), '88004009359');
assert.equal(cleanUpc('PS750'), '');
assert.equal(toYmd('11/29/2026'), '2026-11-29');
assert.equal(toYmd('2026-11-05 10:00'), '2026-11-05');
assert.equal(toYmd('Nov 5, 2026'), '2026-11-05');
assert.equal(toYmd('46355'), '2026-11-29');
assert.deepEqual(periodFromName('Sales 2026-11-01 to 2026-11-30.csv'), { from: '2026-11-01', to: '2026-11-30' });

// column mapping: "Quantity" is stock in an item list but units sold in a sales report
const ih = mapColumns(['Name', 'Price', 'Quantity'], ['name', 'price', 'on_hand']);
assert.equal(ih.on_hand, 2);
const sh = mapColumns(['Item', 'Quantity', 'Net Sales'], ['name', 'sold', 'net']);
assert.equal(sh.sold, 1);
assert.equal(sh.net, 2);

// Clover inventory (.xlsx): barcode in "Product Code" stored as a number, counts in "Quantity"
const clover = await readTable(fx('clover_inventory.xlsx'), 'clover_inventory.xlsx');
assert.equal(detectPos(clover[0]), 'Clover');
assert.equal(looksLike(clover), 'items');
const ci = readItems(clover);
assert.equal(ci.items.length, 27);
const titos = ci.items[0];
assert.equal(titos.name, "Tito's Handmade Vodka 750ml");
assert.equal(titos.upc, '619947000020');
assert.equal(titos.price, 24.99);
assert.equal(titos.cost, 18.5);
assert.equal(titos.on_hand, 14);
assert.equal(titos.category, 'Liquor');
assert.equal(ci.items[3].on_hand, 0, 'zero stock is kept as 0');

// Square item library (.csv): variation name joins the item name; GTIN is the barcode
const sq = await readTable(fx('square_items.csv'), 'square_items.csv');
assert.equal(detectPos(sq[0]), 'Square');
const si = readItems(sq);
assert.deepEqual(si.items.map((i) => i.name), ['Patron Silver 750ml', 'Patron Silver 375ml', 'Lighter']);
assert.equal(si.items[0].upc, '721733000029');
assert.equal(si.items[0].price, 49.99);
assert.equal(si.items[0].cost, 37.5);
assert.equal(si.items[0].on_hand, 8);
assert.equal(si.items[2].upc, '', 'no barcode');

// Square item sales detail: dates per row, Net Sales before tax
const ss = await readTable(fx('square_item_sales.csv'), 'square_item_sales.csv');
assert.equal(looksLike(ss), 'sales');
const sr = readSales(ss, { name: 'square_item_sales.csv' });
assert.equal(sr.sales.length, 50);
assert.deepEqual(sr.period, { from: '2026-11-20', to: '2026-11-29' });
const t175 = sr.sales.find((s) => s.name.includes('1.75L'));
assert.equal(t175.amount, 31.99, 'net sales (after the $8 discount, before tax)');
assert.equal(t175.date, '2026-11-20');
assert.equal(sr.sales.find((s) => s.name.startsWith('Fireball')).qty, 12);

// Modisoft-style daily report: title rows above the header, date written above, total row skipped
const ms = await readTable(fx('modisoft_item_sales.csv'), 'modisoft_item_sales.csv');
const mr = readSales(ms, { name: 'modisoft_item_sales.csv' });
assert.equal(mr.sales.length, 2, 'total row is skipped');
assert.equal(mr.sales[0].upc, '028200003843');
assert.equal(mr.sales[0].date, '2026-11-29');
assert.equal(mr.sales[0].amount, 146.86);
assert.equal(mr.missing_date, false);

// Clover summary: no date inside, so the date comes from the file name
const cs = await readTable(fx('Clover_Item_Sales_2026-11-28.csv'), 'Clover_Item_Sales_2026-11-28.csv');
const cr = readSales(cs, { name: 'Clover_Item_Sales_2026-11-28.csv' });
assert.equal(cr.sales.length, 1);
assert.equal(cr.sales[0].date, '2026-11-28');
assert.equal(cr.sales[0].amount, 89.98);

// gross minus tax when there is no net column
const gt = readSales([['Item', 'Qty Sold', 'Gross Sales', 'Tax', 'Date'], ['Bud Light 6pk', '2', '21.40', '1.40', '2026-11-03']]);
assert.equal(gt.sales[0].amount, 20);

// tab-separated and semicolon files
const tsv = await readTable(new TextEncoder().encode('Name\tUPC\tPrice\nCoors 12pk\t071990095062\t15.99\n'), 'x.txt');
assert.equal(readItems(tsv).items[0].upc, '071990095062');
const semi = await readTable(new TextEncoder().encode('Name;UPC;Price;Cost\nCoors 12pk;071990095062;15.99;11.50\n'), 'x.csv');
assert.equal(readItems(semi).items[0].cost, 11.5);

// plain errors
await assert.rejects(readTable(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]), 'old.xls'), /\.xls/);
assert.throws(() => readSales([['Item', 'Price'], ['x', '1']]), /column names|quantity sold/);
assert.throws(() => readItems([['foo', 'bar'], ['1', '2']]), /column names/);

console.log('readers.test.js: all passed');
