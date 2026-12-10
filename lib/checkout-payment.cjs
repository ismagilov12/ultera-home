'use strict';

function checkoutPayment(method, env = process.env) {
  if (method === 'parts') {
    return {online: true, label: 'Оплата частинами', crmId: Number(env.KEYCRM_PM_INSTALLMENTS || env.KEYCRM_PM_CARD) || 0};
  }
  if (method === 'card') {
    return {online: true, label: 'Оплата карткою', crmId: Number(env.KEYCRM_PM_CARD) || 0};
  }
  return {online: false, label: 'Наложений платіж', crmId: Number(env.KEYCRM_PM_NP) || 0};
}

module.exports = checkoutPayment;
