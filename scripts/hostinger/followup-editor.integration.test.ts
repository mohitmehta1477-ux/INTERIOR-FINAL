// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import mysql from 'mysql2/promise';
import { act, createElement, Fragment } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAccountHandler } from '../../deploy/hostinger/mysql/account-handler.mjs';
import { createSession } from '../../deploy/hostinger/mysql/auth.mjs';

vi.mock('../../src/lib/crm/backend', () => ({ isHostingerBackend:true }));
vi.mock('../../src/lib/crm/db', async () => ({ db:(await import('../../src/lib/crm/adapter.hostinger')).hostingerAdapter }));
vi.mock('../../src/components/crm/AppShell', () => ({
  AppShell: ({ children }: { children: import('react').ReactNode }) => createElement(Fragment,null,children),
  useCurrentUser: () => ({ data: { roles:['sales_head'],profile:{ designation:null } } }),
}));
import { HostingerSalesDashboard } from '../../src/components/crm/HostingerSalesDashboard';

const socketPath = process.env['HOSTINGER_TEST_SOCKET'];
async function waitFor(check: () => boolean) {
  for (let i=0;i<100;i++) { if (check()) return; await act(async () => { await new Promise((resolve) => setTimeout(resolve,20)); }); }
  throw new Error('Follow-up view did not reach the expected saved state');
}

const setValue = (element: HTMLInputElement | HTMLTextAreaElement,value:string) => {
  const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype,'value')?.set?.call(element,value);
  element.dispatchEvent(new Event('input',{ bubbles:true }));
  element.dispatchEvent(new Event('change',{ bubbles:true }));
};

describe.skipIf(!socketPath)('Head dashboard follow-up editor with real MySQL', () => {
  const head = randomUUID(), executive = randomUUID();
  const origin = 'https://crm.example.invalid';
  let pool: mysql.Pool, root: Root, node: HTMLDivElement;
  const client = new QueryClient({ defaultOptions:{ queries:{ retry:false },mutations:{ retry:false } } });
  const nativeFetch = globalThis.fetch;
  beforeAll(async () => {
    pool = mysql.createPool({ socketPath,user:'root',multipleStatements:true,timezone:'Z' });
    await pool.query('CREATE DATABASE followup_editor_test'); await pool.end();
    pool = mysql.createPool({ socketPath,user:'root',database:'followup_editor_test',multipleStatements:true,timezone:'Z' });
    for (const file of ['mysql-baseline.sql','hostinger-login-tables.sql','mysql/lead-support-schema.sql']) await pool.query(readFileSync(`deploy/hostinger/${file}`,'utf8'));
    for (const [id,role] of [[head,'sales_head'],[executive,'sales_executive']]) {
      await pool.execute('INSERT INTO profiles (id,email,full_name,is_active,joined_on) VALUES (?,?,?,1,?)',[id,`${id}@example.invalid`,role,'2026-12-01']);
      await pool.execute('INSERT INTO user_roles (id,user_id,role) VALUES (?,?,?)',[randomUUID(),id,role]);
      await pool.execute('INSERT INTO hostinger_identities (id,email,email_verified_at) VALUES (?,?,UTC_TIMESTAMP(6))',[id,`${id}@example.invalid`]);
    }
    const session = createSession();
    await pool.execute('INSERT INTO hostinger_sessions (token_hash,user_id,expires_at) VALUES (?,?,?)',[session.tokenHash,head,session.expiresAt]);
    const handler = createAccountHandler({ pool,origin,consumeRateLimit:async () => true });
    globalThis.fetch = async (input,init) => { const headers = new Headers(init?.headers); headers.set('origin',origin); headers.set('cookie',`__Host-crm_session=${session.token}`); const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url; return handler(new Request(new URL(target,origin),{ ...init,headers })); };
    const created = await fetch('/api/hostinger/account',{ method:'POST',body:JSON.stringify({ action:'create-lead',data:{ name:'Asha consultation',phone:'9876543210',email:null,city:'Delhi',project_type:'full_home',budget:null,status:'follow_up',source:'Test',notes:null,next_follow_up:'2026-01-01',assigned_to:executive } }) });
    expect(created.status).toBe(201);
    Object.assign(globalThis,{ IS_REACT_ACT_ENVIRONMENT:true });
    node = document.createElement('div'); document.body.append(node); root = createRoot(node);
    const route = createRootRoute({ component:HostingerSalesDashboard });
    const router = createRouter({ routeTree:route,history:createMemoryHistory({ initialEntries:['/'] }) });
    await act(async () => { root.render(createElement(QueryClientProvider,{ client },createElement(RouterProvider,{ router }))); });
  });
  afterAll(async () => {
    if (root) await act(async () => root.unmount());
    client.clear(); node?.remove(); globalThis.fetch = nativeFetch;
    if (pool) { await pool.query('DROP DATABASE followup_editor_test'); await pool.end(); }
  });
  it('saves next date, outcome and notes through the form and reads them back on the Head dashboard', async () => {
    await waitFor(() => node.textContent?.includes('Asha consultation') ?? false);
    const update = [...node.querySelectorAll('button')].find((button) => button.textContent?.includes('Update follow-up'));
    if (!update) throw new Error('Follow-up action missing');
    await act(async () => update.click());
    const next = document.querySelector<HTMLInputElement>('#nextfu');
    const outcome = document.querySelector<HTMLInputElement>('#outcome');
    const notes = document.querySelector<HTMLTextAreaElement>('#anotes');
    if (!next || !outcome || !notes) throw new Error('Follow-up fields missing');
    await act(async () => { setValue(next,'2027-01-15');setValue(outcome,'Consultation rescheduled');setValue(notes,'Customer requested an afternoon call'); });
    const form = notes.closest('form'); if (!form) throw new Error('Follow-up form missing');
    await act(async () => form.dispatchEvent(new Event('submit',{ bubbles:true,cancelable:true })));
    await waitFor(() => node.textContent?.includes('2027-01-15') && node.textContent.includes('Customer requested an afternoon call') || false);
    expect(node.textContent).toContain('Consultation rescheduled');
    const [rows] = await pool.query<mysql.RowDataPacket[]>('SELECT l.next_follow_up,a.notes,a.outcome,a.user_id FROM leads l JOIN lead_activities a ON a.lead_id=l.id WHERE l.name=?',['Asha consultation']);
    expect(new Date(rows[0]?.['next_follow_up']).toISOString().slice(0,10)).toBe('2027-01-15');
    expect(rows[0]?.['notes']).toBe('Customer requested an afternoon call');
    expect(rows[0]?.['outcome']).toBe('Consultation rescheduled');
    expect(rows[0]?.['user_id']).toBe(head);
  });
});