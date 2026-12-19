import { describe, expect, it, vi } from 'vitest';
import { accountFailure } from '../../deploy/hostinger/mysql/account-errors.mjs';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';

describe('safe Hostinger account diagnostics', () => {
  it.each([
    ['ER_NO_SUCH_TABLE', 'database-table-missing'],
    ['ER_ACCESS_DENIED_ERROR', 'database-access-denied'],
    ['ER_BAD_FIELD_ERROR', 'database-schema-mismatch'],
    ['ECONNREFUSED', 'database-connection-refused'],
    ['ETIMEDOUT', 'database-connection-timeout'],
  ])('classifies %s without exposing provider details', (code, diagnostic) => {
    const result = accountFailure({ code, message: 'private-password private-host SELECT private-data' });
    expect(result.diagnostic).toBe(diagnostic);
    expect(JSON.stringify(result)).not.toContain('private-');
  });

  it('never echoes an unknown provider code or message', () => {
    const result = accountFailure({ code: 'private-code', message: 'private-password' });
    expect(result.diagnostic).toBe('account-operation-failed');
    expect(JSON.stringify(result)).not.toContain('private-');
  });
  it.each([
    ['hostinger_sessions', 'database-login-missing'],
    ['hostinger_lead_email_jobs', 'database-lead-support-missing'],
    ['hostinger_quotation_reviews', 'database-quotation-support-missing'],
    ['hostinger_payment_links', 'database-payment-support-missing'],
    ['hostinger_payment_proofs', 'database-payment-support-missing'],
  ])('identifies only allowlisted missing table groups for %s', (table, diagnostic) => {
    const result = accountFailure({ code: 'ER_NO_SUCH_TABLE', sqlMessage: `Table 'private_database.${table}' doesn't exist` });
    expect(result.diagnostic).toBe(diagnostic);
    expect(JSON.stringify(result)).not.toContain('private_database');
  });

  it('reports a missing rate-limit table safely through the setup handler', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const handler = createAccountHandler({
        pool: {}, origin: 'https://crm.example.invalid',
        consumeRateLimit: async () => { throw { code: 'ER_NO_SUCH_TABLE', message: 'private-table-and-password' }; },
      });
      const response = await handler(new Request('https://crm.example.invalid/api/hostinger/account', {
        method: 'POST', headers: { origin: 'https://crm.example.invalid' },
        body: JSON.stringify({ action: 'setup-admin', data: {} }),
      }));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: accountFailure({ code: 'ER_NO_SUCH_TABLE' }).message });
      expect(log).toHaveBeenCalledExactlyOnceWith('hostinger account operation:', 'database-table-missing', expect.stringMatching(/^action=[a-z-]+ type=[A-Za-z]+ code=ER_NO_SUCH_TABLE$/));
    } finally { log.mockRestore(); }
  });
});