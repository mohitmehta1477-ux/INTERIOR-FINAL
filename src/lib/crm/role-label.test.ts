import { describe, expect, it } from 'vitest';
import { employeeRoleLabel } from './types';

describe('Position shown for a signed-in employee', () => {
  it('shows the real designation instead of "Team member" or "Team head"', () => {
    expect(employeeRoleLabel(['team_member'], 'Social Media Head')).toBe('Social Media Head');
    expect(employeeRoleLabel(['team_head'], 'Social Media Head')).toBe('Social Media Head');
    expect(employeeRoleLabel(['team_head', 'team_member'], ' Video Editor ')).toBe('Video Editor');
  });
  it('falls back to the role name when HR saved no designation', () => {
    expect(employeeRoleLabel(['team_member'], null)).toBe('Team member');
    expect(employeeRoleLabel(['team_head'], '  ')).toBe('Team head');
  });
  it('shows the saved designation for every role, not only Social Media', () => {
    expect(employeeRoleLabel(['super_admin'], 'Director')).toBe('Director');
    expect(employeeRoleLabel(['sales_executive'], 'Sales Manager')).toBe('Sales Manager');
    expect(employeeRoleLabel(['finance_executive'], 'Accountant')).toBe('Accountant');
    expect(employeeRoleLabel(['hr_executive'], 'HR Recruiter')).toBe('HR Recruiter');
    expect(employeeRoleLabel(['team_member', 'sales_executive'], 'Graphic Designer')).toBe('Graphic Designer');
  });
  it('shows role names only when no designation is saved', () => {
    expect(employeeRoleLabel(['sales_executive', 'finance_head'], null)).toBe('Sales executive · Finance head');
  });
});
