import type { Locale } from './config';
import adjustmentReasonsEn from '../messages/en/adjustment_reasons.json';
import attachmentEn from '../messages/en/attachment.json';
import attendanceEn from '../messages/en/attendance.json';
import auditEn from '../messages/en/audit.json';
import authEn from '../messages/en/auth.json';
import bookingEn from '../messages/en/booking.json';
import branchEn from '../messages/en/branch.json';
import calendarEn from '../messages/en/calendar.json';
import cancelReasonEn from '../messages/en/cancelReason.json';
import commissionEn from '../messages/en/commission.json';
import commonEn from '../messages/en/common.json';
import customerEn from '../messages/en/customer.json';
import devicesEn from '../messages/en/devices.json';
import devuiEn from '../messages/en/devui.json';
import discountsEn from '../messages/en/discounts.json';
import earningsEn from '../messages/en/earnings.json';
import eligibilityEn from '../messages/en/eligibility.json';
import employeeEn from '../messages/en/employee.json';
import errorEn from '../messages/en/error.json';
import fieldEn from '../messages/en/field.json';
import inboxEn from '../messages/en/inbox.json';
import leaveEn from '../messages/en/leave.json';
import leaveTypeEn from '../messages/en/leaveType.json';
import maintenanceEn from '../messages/en/maintenance.json';
import meEn from '../messages/en/me.json';
import moneyEn from '../messages/en/money.json';
import navEn from '../messages/en/nav.json';
import notificationEn from '../messages/en/notification.json';
import permissionEn from '../messages/en/permission.json';
import posEn from '../messages/en/pos.json';
import pricesEn from '../messages/en/prices.json';
import productCategoriesEn from '../messages/en/product_categories.json';
import productsEn from '../messages/en/products.json';
import profileEn from '../messages/en/profile.json';
import purchasesEn from '../messages/en/purchases.json';
import pwaEn from '../messages/en/pwa.json';
import reasonEn from '../messages/en/reason.json';
import receiptEn from '../messages/en/receipt.json';
import receiptsEn from '../messages/en/receipts.json';
import reportEn from '../messages/en/report.json';
import reportsEn from '../messages/en/reports.json';
import roleEn from '../messages/en/role.json';
import rolesEn from '../messages/en/roles.json';
import scheduleEn from '../messages/en/schedule.json';
import searchEn from '../messages/en/search.json';
import servicesEn from '../messages/en/services.json';
import settingsEn from '../messages/en/settings.json';
import siteEn from '../messages/en/site.json';
import statusEn from '../messages/en/status.json';
import stockEn from '../messages/en/stock.json';
import suppliersEn from '../messages/en/suppliers.json';
import teamEn from '../messages/en/team.json';
import todayEn from '../messages/en/today.json';
import transfersEn from '../messages/en/transfers.json';
import warningEn from '../messages/en/warning.json';
import websiteEn from '../messages/en/website.json';
import adjustmentReasonsMy from '../messages/my/adjustment_reasons.json';
import attachmentMy from '../messages/my/attachment.json';
import attendanceMy from '../messages/my/attendance.json';
import auditMy from '../messages/my/audit.json';
import authMy from '../messages/my/auth.json';
import bookingMy from '../messages/my/booking.json';
import branchMy from '../messages/my/branch.json';
import calendarMy from '../messages/my/calendar.json';
import cancelReasonMy from '../messages/my/cancelReason.json';
import commissionMy from '../messages/my/commission.json';
import commonMy from '../messages/my/common.json';
import customerMy from '../messages/my/customer.json';
import devicesMy from '../messages/my/devices.json';
import devuiMy from '../messages/my/devui.json';
import discountsMy from '../messages/my/discounts.json';
import earningsMy from '../messages/my/earnings.json';
import eligibilityMy from '../messages/my/eligibility.json';
import employeeMy from '../messages/my/employee.json';
import errorMy from '../messages/my/error.json';
import fieldMy from '../messages/my/field.json';
import inboxMy from '../messages/my/inbox.json';
import leaveMy from '../messages/my/leave.json';
import leaveTypeMy from '../messages/my/leaveType.json';
import maintenanceMy from '../messages/my/maintenance.json';
import meMy from '../messages/my/me.json';
import moneyMy from '../messages/my/money.json';
import navMy from '../messages/my/nav.json';
import notificationMy from '../messages/my/notification.json';
import permissionMy from '../messages/my/permission.json';
import posMy from '../messages/my/pos.json';
import pricesMy from '../messages/my/prices.json';
import productCategoriesMy from '../messages/my/product_categories.json';
import productsMy from '../messages/my/products.json';
import profileMy from '../messages/my/profile.json';
import purchasesMy from '../messages/my/purchases.json';
import pwaMy from '../messages/my/pwa.json';
import reasonMy from '../messages/my/reason.json';
import receiptMy from '../messages/my/receipt.json';
import receiptsMy from '../messages/my/receipts.json';
import reportMy from '../messages/my/report.json';
import reportsMy from '../messages/my/reports.json';
import roleMy from '../messages/my/role.json';
import rolesMy from '../messages/my/roles.json';
import scheduleMy from '../messages/my/schedule.json';
import searchMy from '../messages/my/search.json';
import servicesMy from '../messages/my/services.json';
import settingsMy from '../messages/my/settings.json';
import siteMy from '../messages/my/site.json';
import statusMy from '../messages/my/status.json';
import stockMy from '../messages/my/stock.json';
import suppliersMy from '../messages/my/suppliers.json';
import teamMy from '../messages/my/team.json';
import todayMy from '../messages/my/today.json';
import transfersMy from '../messages/my/transfers.json';
import warningMy from '../messages/my/warning.json';
import websiteMy from '../messages/my/website.json';

// The messages of one language, one JSON file per namespace (D-PLT-03 · AD-L10N-01 · design D6).
// Keep each map sorted by namespace; new entries go in their sorted place (the order of the imports
// above). The English files define the key set; `pnpm i18n:check` keeps Myanmar equal to it.
const MESSAGES = {
  en: {
    adjustment_reasons: adjustmentReasonsEn,
    attachment: attachmentEn,
    attendance: attendanceEn,
    audit: auditEn,
    auth: authEn,
    booking: bookingEn,
    branch: branchEn,
    calendar: calendarEn,
    cancelReason: cancelReasonEn,
    commission: commissionEn,
    common: commonEn,
    customer: customerEn,
    devices: devicesEn,
    devui: devuiEn,
    discounts: discountsEn,
    earnings: earningsEn,
    eligibility: eligibilityEn,
    employee: employeeEn,
    error: errorEn,
    field: fieldEn,
    inbox: inboxEn,
    leave: leaveEn,
    leaveType: leaveTypeEn,
    maintenance: maintenanceEn,
    me: meEn,
    money: moneyEn,
    nav: navEn,
    notification: notificationEn,
    permission: permissionEn,
    pos: posEn,
    prices: pricesEn,
    product_categories: productCategoriesEn,
    products: productsEn,
    profile: profileEn,
    purchases: purchasesEn,
    pwa: pwaEn,
    reason: reasonEn,
    receipt: receiptEn,
    receipts: receiptsEn,
    report: reportEn,
    reports: reportsEn,
    role: roleEn,
    roles: rolesEn,
    schedule: scheduleEn,
    search: searchEn,
    services: servicesEn,
    settings: settingsEn,
    site: siteEn,
    status: statusEn,
    stock: stockEn,
    suppliers: suppliersEn,
    team: teamEn,
    today: todayEn,
    transfers: transfersEn,
    warning: warningEn,
    website: websiteEn,
  },
  my: {
    adjustment_reasons: adjustmentReasonsMy,
    attachment: attachmentMy,
    attendance: attendanceMy,
    audit: auditMy,
    auth: authMy,
    booking: bookingMy,
    branch: branchMy,
    calendar: calendarMy,
    cancelReason: cancelReasonMy,
    commission: commissionMy,
    common: commonMy,
    customer: customerMy,
    devices: devicesMy,
    devui: devuiMy,
    discounts: discountsMy,
    earnings: earningsMy,
    eligibility: eligibilityMy,
    employee: employeeMy,
    error: errorMy,
    field: fieldMy,
    inbox: inboxMy,
    leave: leaveMy,
    leaveType: leaveTypeMy,
    maintenance: maintenanceMy,
    me: meMy,
    money: moneyMy,
    nav: navMy,
    notification: notificationMy,
    permission: permissionMy,
    pos: posMy,
    prices: pricesMy,
    product_categories: productCategoriesMy,
    products: productsMy,
    profile: profileMy,
    purchases: purchasesMy,
    pwa: pwaMy,
    reason: reasonMy,
    receipt: receiptMy,
    receipts: receiptsMy,
    report: reportMy,
    reports: reportsMy,
    role: roleMy,
    roles: rolesMy,
    schedule: scheduleMy,
    search: searchMy,
    services: servicesMy,
    settings: settingsMy,
    site: siteMy,
    status: statusMy,
    stock: stockMy,
    suppliers: suppliersMy,
    team: teamMy,
    today: todayMy,
    transfers: transfersMy,
    warning: warningMy,
    website: websiteMy,
  },
} as const;

export type Messages = (typeof MESSAGES)['en'];

/**
 * The messages of a language. Receipts are printed in English only (AD-RCPT-01), so the Myanmar
 * `receipt.*` values are `null` until a Myanmar receipt is wanted (owner 12/Oct/2026);
 * `ReceiptRenderer` reads `receipt.*` from `loadMessages('en')` alone, never from the UI language.
 */
export function loadMessages(locale: Locale): Messages {
  return MESSAGES[locale] as Messages;
}
