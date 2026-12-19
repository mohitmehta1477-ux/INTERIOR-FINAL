// Never include database messages, queries, connection details or submitted data.
const categories = new Map([
  ['ER_NO_SUCH_TABLE', ['database-table-missing', 'A required CRM database table is missing. Check the configured database and import the additive Hostinger setup tables; do not reimport or delete existing CRM records.']],
  ['ER_BAD_FIELD_ERROR', ['database-schema-mismatch', 'The login database structure does not match the required setup.']],
  ['ER_ACCESS_DENIED_ERROR', ['database-access-denied', 'The server cannot sign in to the database. Check the Hostinger database user and password.']],
  ['ER_DBACCESS_DENIED_ERROR', ['database-permission-denied', 'The database user does not have access to the configured CRM database.']],
  ['ER_BAD_DB_ERROR', ['database-not-found', 'The configured CRM database could not be found.']],
  ['ECONNREFUSED', ['database-connection-refused', 'The server could not connect to the database. Check the Hostinger database host and port.']],
  ['ETIMEDOUT', ['database-connection-timeout', 'The database connection timed out.']],
  ['ENOTFOUND', ['database-host-not-found', 'The configured database host could not be found.']],
  ['ER_TABLEACCESS_DENIED_ERROR', ['database-table-permission-denied', 'The database user does not have the permissions needed for login setup.']],
]);

export function accountFailure(error) {
  const code = error && typeof error === 'object' && typeof error.code === 'string' ? error.code : '';
  if (code === 'ER_NO_SUCH_TABLE') {
    const raw = typeof error.sqlMessage === 'string' ? error.sqlMessage : typeof error.message === 'string' ? error.message : '';
    const missing = raw.match(/Table ['`](?:[^'`]+\.)?([a-z_]+)['`] doesn't exist/i)?.[1];
    const groups = {
      hostinger_identities: 'login', hostinger_sessions: 'login', hostinger_rate_limits: 'login',
      hostinger_lead_files: 'lead-support', hostinger_lead_email_jobs: 'lead-support',
      hostinger_quotation_reviews: 'quotation-support',
      hostinger_payment_links: 'payment-support', hostinger_payment_proofs: 'payment-support',
      hostinger_task_files: 'task-support', hostinger_employee_document_files: 'hr-support', hostinger_escalation_files: 'issue-support', hostinger_site_visit_photos: 'visit-support', hostinger_customer_invites: 'customer-support', hostinger_password_resets: 'password-reset-support',
      hostinger_handover_files: 'handover-support', hostinger_handover_links: 'handover-support', hostinger_date_request_links: 'date-request-support',
    };
    const group = missing && Object.hasOwn(groups, missing) ? groups[missing] : null;
    const messages = {
      login: 'Hostinger login setup tables are missing. Import the additive login setup tables into the configured CRM database.',
      'lead-support': 'Hostinger lead-support tables are missing. Import the additive lead-support setup tables into the configured CRM database.',
      'quotation-support': 'Hostinger quotation review tables are missing. Import the additive quotation setup tables into the configured CRM database.',
      'payment-support': 'Hostinger payment-support tables are missing. Import the additive payment setup tables into the configured CRM database.',
      'date-request-support': 'Hostinger date change tables are missing. Import the additive date change setup table into the configured CRM database.',
  'handover-support': 'Hostinger handover tables are missing. Import the additive handover setup tables into the configured CRM database.',
      'visit-support': 'Hostinger site visit photo table is missing. Import the additive site visit setup table into the configured CRM database.',
      'issue-support': 'Hostinger customer issue file table is missing. Import the additive issue setup table into the configured CRM database.',
      'password-reset-support': 'Hostinger password reset table is missing. Import the additive Hostinger setup tables into the configured CRM database.',
      'customer-support': 'Hostinger customer invitation table is missing. Import the additive customer setup table into the configured CRM database.',
      'hr-support': 'Hostinger employee document table is missing. Import the additive HR setup table into the configured CRM database.',
      'task-support': 'Hostinger task file table is missing. Import the additive task setup table into the configured CRM database.',
    };
    if (group) return { diagnostic: `database-${group}-missing`, message: messages[group] };
  }
  const category = categories.get(code);
  return category
    ? { diagnostic: category[0], message: category[1] }
    : { diagnostic: 'account-operation-failed', message: 'Account operation could not be completed. Check the Hostinger runtime logs.' };
}