'use strict';

// Treat the stored, signature-checked provider events as payment evidence.
// The selected method, order acceptance, and return-URL parameters are not evidence.
const states = {
  paid: ['Оплату підтверджено', 'ok', 'Банк підтвердив оплату цього замовлення.'],
  pending: ['Очікує оплати', 'info', 'Підтвердження від банку ще немає.'],
  processing: ['Оплата перевіряється', 'info', 'Дочекайтеся підтвердження від банку.'],
  failed: ['Оплату не підтверджено', 'bad', 'Остання підтверджена банком спроба не пройшла або час на оплату минув.'],
  cancelled: ['Оплату скасовано', 'bad', 'Банк повідомив про скасування операції.'],
  refund: ['Повернення оплати', 'info', 'Банк повідомив про повернення. За деталями зверніться до підтримки.'],
  unavailable: ['Статус оплати недоступний', 'info', 'Не вдалося перевірити оплату. Оновіть статус або зверніться до підтримки.']
};

function minor(value) {
  if (value == null || value === '' || !Number.isFinite(Number(value))) return null;
  return Math.round(Number(value) * 100);
}

function display(state) {
  const [label, tone, detail] = states[state];
  return { state, label, tone, detail };
}

function describeOnlinePayment(rows, total) {
  if (!Array.isArray(rows)) return display('unavailable');
  const amount = minor(total);
  if (!(amount > 0)) return display('unavailable');
  const valid = rows.filter(row => row && String(row.currency || '').toUpperCase() === 'UAH');
  const statuses = list => new Set(list.map(row => String(row.transaction_status || '').toLowerCase()));
  const matching = statuses(valid.filter(row => minor(row.amount) === amount));
  const related = statuses(valid.filter(row => minor(row.amount) > 0 && minor(row.amount) <= amount));

  // Never label an order fully paid after a recorded reversal. A refund may be partial.
  if (related.has('refunded') || related.has('refundinprocessing')) return display('refund');
  if (matching.has('voided')) return display('cancelled');
  if (matching.has('approved')) return display('paid');
  if (statuses(rows).has('approved')) return display('unavailable');
  if (matching.has('declined') || matching.has('expired')) return display('failed');
  if (['pending', 'inprocessing', 'waitingauthcomplete'].some(s => matching.has(s))) return display('processing');
  return display('pending');
}

module.exports = { describeOnlinePayment };
