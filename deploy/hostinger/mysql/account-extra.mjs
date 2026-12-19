/** Node-only: the data management, payroll and ad budget actions of the account handler, kept apart so that file stays readable.
 * Each action resolves the session and checks the person's rights itself, exactly like the actions in account-handler.mjs. */
import * as hr from './hr.mjs';
import * as adsBudget from './ads-budget.mjs';
import * as socialAdmin from './social-admin.mjs';
import * as hrAdmin from './hr-admin.mjs';

import {growth} from './growth.mjs';
import {studio} from './studio.mjs';
const ACTIONS = {
  'social-studio':async ctx=>({status:200,body:await studio(ctx)}),
  'social-growth':async ctx=>({status:200,body:await growth(ctx)}),
  'social-admin-data': async ({ pool, token, data }) => ({ status: 200, body: await socialAdmin.socialAdminData(pool, token, data) }),
  'social-admin-delete-tasks': async ({ pool, token, data }) => ({ status: 200, body: await socialAdmin.deleteSocialTasks(pool, token, data) }),
  'social-admin-delete-publications': async ({ pool, token, data }) => ({ status: 200, body: await socialAdmin.deleteSocialPublications(pool, token, data) }),
  'social-admin-delete-files': async ({ pool, token, data }) => ({ status: 200, body: await socialAdmin.deleteSocialFiles(pool, token, data) }),
  'hr-admin-data': async ({ pool, token, data }) => ({ status: 200, body: await hrAdmin.hrAdminData(pool, token, data) }),
  'hr-admin-delete': async ({ pool, token, data }) => ({ status: 200, body: await hrAdmin.deleteHrRecords(pool, token, data) }),
  'ads-budget-request': async ({ pool, token, data }) => ({ status: 201, body: await adsBudget.requestAdBudget(pool, token, data) }),
  'ads-budget-decide': async ({ pool, token, data, fetch }) => ({ status: 200, body: await adsBudget.decideAdBudget(pool, token, data, { fetch }) }),
  'hr-policy': async ({ pool, token }) => ({ status: 200, body: await hr.getHrPolicy(pool, token) }),
  'save-hr-policy': async ({ pool, token, data }) => ({ status: 200, body: await hr.saveHrPolicy(pool, token, data) }),
  'leave-balances': async ({ pool, token, data }) => ({ status: 200, body: await hr.listLeaveBalances(pool, token, data) }),
  'attendance-corrections': async ({ pool, token }) => ({ status: 200, body: { corrections: await hr.listAttendanceCorrections(pool, token) } }),
  'request-attendance-correction': async ({ pool, token, data }) => ({ status: 201, body: await hr.requestAttendanceCorrection(pool, token, data) }),
  'decide-attendance-correction': async ({ pool, token, data }) => ({ status: 200, body: await hr.decideAttendanceCorrection(pool, token, data) }),
  'salary-structures': async ({ pool, token }) => ({ status: 200, body: await hr.listSalaryStructures(pool, token) }),
  'save-salary-structure': async ({ pool, token, data }) => ({ status: 200, body: await hr.saveSalaryStructure(pool, token, data) }),
  'delete-salary-structure': async ({ pool, token, data }) => ({ status: 200, body: await hr.deleteSalaryStructure(pool, token, data) }),
  'employee-pay': async ({ pool, token }) => ({ status: 200, body: await hr.listEmployeePay(pool, token) }),
  'save-employee-pay': async ({ pool, token, data }) => ({ status: 200, body: await hr.saveEmployeePay(pool, token, data) }),
  'payroll-preview': async ({ pool, token, data }) => ({ status: 200, body: await hr.payrollPreview(pool, token, data) }),
  'run-payroll': async ({ pool, token, data }) => ({ status: 200, body: await hr.runPayroll(pool, token, data) }),
  'finalise-salary-slips': async ({ pool, token, data }) => ({ status: 200, body: await hr.finaliseSalarySlips(pool, token, data) }),
};
export const EXTRA_ACTIONS = Object.keys(ACTIONS);
/** The reply for one of these actions, or null when the action belongs to the main handler. */
export const runExtraAction = (action, context) => (Object.hasOwn(ACTIONS, action) ? ACTIONS[action](context) : null);

export const EXTRA_ERRORS = {
  'payroll-closed': [409, 'Payroll is closed. HR Head or Super Admin must reopen this month before changes.'],
  'leave-day-protected': [409, 'An approved leave covers this date. Review the leave first.'],
  'leave-overlap': [409, 'A leave request already covers these dates.'],
  'salary-invalid-total': [400, 'Deductions cannot exceed gross earnings.'],
  'leave-balance-short': [409, 'Not enough leave balance for these days. Apply for fewer days or choose unpaid leave.'],
  'correction-future': [400, 'A correction can only be asked for today or an earlier day.'],
  'correction-times': [400, 'Check-out must be after check-in.'],
  'correction-pending': [409, 'A correction request for this day is already waiting.'],
  'correction-decided': [409, 'This correction request has already been decided.'],
  'hr-tables-missing': [409, 'This needs the latest database tables. Ask the Super Admin to import all-additive-tables.sql.'],
  'hr-policy-invalid': [400, 'Check the shift timings and policy values.'],
  'salary-structure-invalid': [400, 'A salary structure needs at least one earning, a different name for each row, and earnings of at most 100% of gross.'],
  'salary-structure-name-taken': [409, 'A salary structure with this name already exists.'],
  'salary-structure-in-use': [409, 'This salary structure is set for employees. Change their pay set-up first.'],
  'payroll-review-required': [403, 'Only the HR Head or Super Admin can finalise a salary slip or change a finalised one.'],
  'ads-budget-not-increase': [400, 'Enter a daily budget higher than the current one. A lower budget is set by pausing or a revision.'],
  'ads-budget-pending': [409, 'A budget request for this campaign is already waiting for approval.'],
  'ads-budget-refused': [409, 'A budget can be raised only on a launched campaign, by its employee or reviewer, and approved by a reviewer who did not ask for it.'],
};
