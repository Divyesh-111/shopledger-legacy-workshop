'use strict';

var test = require('node:test');
var assert = require('node:assert/strict');
var pricing = require('../lib/pricing');
var tax = require('../lib/tax');
var invoice = require('../lib/invoice');
var reports = require('../lib/reports');

function sampleItems() {
  return [
    { id: 1, name: 'Rice', sku: 'RICE', hsn: '1006', price: 100, qty: 2 },
    { id: 2, name: 'Tea', sku: 'TEA', hsn: '0902', price: 50, qty: 2 }
  ];
}

test('invoice applies the same HSN slabs and GST totals as order pricing', function () {
  var items = sampleItems();
  var ledger = pricing.computeTotals(items, '');
  var figures = invoice.computeInvoiceFigures({ items: items });

  assert.equal(tax.getSlabPercent(items[0]), 5);
  assert.equal(tax.getSlabPercent(items[1]), 18);
  assert.deepEqual(
    { subtotal: ledger.subtotal, tax: ledger.tax, total: ledger.total },
    { subtotal: 300, tax: 28, total: 328 }
  );
  assert.deepEqual(
    { subtotal: figures.subtotal, tax: figures.tax, cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: 300, tax: 28, cgst: 14, sgst: 14, total: 328 }
  );
  assert.deepEqual(figures.rows.map(function (row) { return row.gstPercent; }), [5, 18]);
});

test('invoice applies the same subtotal coupon and discount cap as order pricing', function () {
  var items = sampleItems();
  var ledger = pricing.computeTotals(items, 'WELCOME');
  var figures = invoice.computeInvoiceFigures({ items: items, coupon: 'WELCOME' });

  assert.deepEqual(
    { discount: ledger.discount, tax: ledger.tax, total: ledger.total },
    { discount: 15, tax: 26.6, total: 311.6 }
  );
  assert.deepEqual(
    { discount: figures.discount, tax: figures.tax, total: figures.total },
    { discount: 15, tax: 26.6, total: 311.6 }
  );
});

test('invoice interprets decimal gstRate the same way as tax pricing', function () {
  var item = { name: 'Rice', hsn: '1006', price: 100, qty: 1, gstRate: 0.05 };
  var figures = invoice.computeInvoiceFigures({ items: [item] });

  assert.equal(tax.getRateForItem(item), 0.05);
  assert.deepEqual(
    { invoicePercent: figures.rows[0].gstPercent, invoiceTax: figures.tax, invoiceTotal: figures.total },
    { invoicePercent: 5, invoiceTax: 5, invoiceTotal: 105 }
  );
});

test('reconciliation matches invoice tax and total to the in-memory billed order', function () {
  var items = sampleItems();
  var ledger = pricing.computeTotals(items, '');
  var db = {
    orders: [{ id: 42, date: '2026-11-28', customer: 'A Customer', coupon: '', items: items,
      subtotal: ledger.subtotal, discount: ledger.discount, tax: ledger.tax, total: ledger.total }],
    products: [], customers: []
  };
  var reconciliation = reports.getGstReconciliation(db);

  assert.equal(reconciliation.totalChecked, 1);
  assert.equal(reconciliation.mismatchCount, 0);
  assert.equal(reconciliation.totalDelta, 0);
  assert.deepEqual(
    { ledgerTax: reconciliation.rows[0].ledgerTax, invoiceTax: reconciliation.rows[0].invoiceTax,
      ledgerTotal: reconciliation.rows[0].ledgerTotal, invoiceTotal: reconciliation.rows[0].invoiceTotal,
      delta: reconciliation.rows[0].delta, matched: reconciliation.rows[0].matched },
    { ledgerTax: 28, invoiceTax: 28, ledgerTotal: 328, invoiceTotal: 328, delta: 0, matched: true }
  );
});

test('rendered invoice shows the billed total without a mismatch notice', function () {
  var items = sampleItems();
  var ledger = pricing.computeTotals(items, '');
  var html = invoice.render({ id: 42, date: '2026-11-28', customer: 'A Customer', items: items,
    subtotal: ledger.subtotal, discount: ledger.discount, tax: ledger.tax, total: ledger.total });

  assert.match(html, /Invoice Total<\/td><td class="r">[^0-9]*328\.00/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);
});

test('invoice figures match the totals the customer was billed', function () {
  var items = sampleItems();
  var ledger = pricing.computeTotals(items, 'WELCOME');
  var figures = invoice.computeInvoiceFigures({ items: items, coupon: 'WELCOME' });

  assert.deepEqual(
    { subtotal: figures.subtotal, discount: figures.discount, tax: figures.tax,
      cgst: figures.cgst, sgst: figures.sgst, total: figures.total },
    { subtotal: ledger.subtotal, discount: ledger.discount, tax: ledger.tax,
      cgst: ledger.cgst, sgst: ledger.sgst, total: ledger.total }
  );
});
