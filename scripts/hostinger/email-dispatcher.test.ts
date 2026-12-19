import { afterEach, describe, expect, it, vi } from 'vitest';
import nodemailer, { createTransport } from 'nodemailer';
import { createLeadMailer } from '../../deploy/hostinger/mysql/lead-email.mjs';
import { createEmailDispatcher } from '../../deploy/hostinger/mysql/email-dispatcher.mjs';
import { PDFDocument } from 'pdf-lib';

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

/** A real transport that never opens a connection, built before createTransport is replaced. */
const idleTransport = () => createTransport({ jsonTransport: true });

describe('Hostinger Gmail and automatic event email delivery', () => {
  it('sends the saved offer as a real PDF attachment to one candidate through the existing SMTP sender', async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ['candidate@example.invalid'] });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue(Object.assign(idleTransport(), { sendMail }));
    const send = createLeadMailer({ SMTP_USER: 'hr@example.invalid', SMTP_PASS: 'synthetic-test-only' });
    if (!send) throw new Error('Expected configured sender');
    await send({ event_key: 'offer-letter:test:revision', recipient: 'candidate@example.invalid', subject: 'Your offer letter', body: JSON.stringify({ candidateName: 'Candidate One', letterBody: 'Dear Candidate One,\n\nAnnual CTC: INR 600,000.' }) });
    const message = sendMail.mock.calls[0]?.[0];
    expect(message.to).toBe('candidate@example.invalid');
    expect(message.attachments).toHaveLength(1);
    expect(message.attachments[0].filename).toBe('Offer-Letter-Candidate-One.pdf');
    expect(message.attachments[0].contentType).toBe('application/pdf');
    const doc = await PDFDocument.load(message.attachments[0].content);
    expect(doc.getPageCount()).toBe(1);
  });
  it('uses a short stable message ID for long customer invitation event keys', async () => {
    const sendMail = vi.fn().mockResolvedValue({ accepted: ['customer@example.invalid'] });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue(Object.assign(idleTransport(), { sendMail }));
    const send = createLeadMailer({ SMTP_USER: 'sales@example.invalid', SMTP_PASS: 'synthetic-test-only' });
    if (!send) throw new Error('Expected configured sender');
    const eventKey = `customer:${crypto.randomUUID()}:invite:${'a'.repeat(64)}`;
    await send({ event_key: eventKey, recipient: 'customer@example.invalid', subject: 'Your project login', body: 'Set your password' });
    const first: unknown = sendMail.mock.calls[0]?.[0].messageId;
    if (typeof first !== 'string') throw new Error('Expected a message id');
    expect(first).toMatch(/^<[a-f0-9]{64}@example\.invalid>$/);
    expect(first.length).toBeLessThan(100);
    await send({ event_key: eventKey, recipient: 'customer@example.invalid', subject: 'Your project login', body: 'Set your password' });
    expect(sendMail.mock.calls[1]?.[0].messageId).toBe(first);
  });

  it('configures Gmail for a Google Workspace company address with SMTP_USER and SMTP_PASS', () => {
    const idle = idleTransport();
    const transport = vi.spyOn(nodemailer, 'createTransport').mockReturnValue(idle);
    expect(createLeadMailer({ SMTP_USER: 'mail@example.invalid', SMTP_PASS: 'synthetic-test-only' })).toBeTypeOf('function');
    const options = transport.mock.calls[0]?.[0];
    expect(options).toMatchObject({ host: 'smtp.gmail.com', port: 465, secure: true, requireTLS: true, tls: { rejectUnauthorized: true } });
  });

  it('preserves an explicit non-Google SMTP server and TLS port', () => {
    const idle = idleTransport();
    const transport = vi.spyOn(nodemailer, 'createTransport').mockReturnValue(idle);
    createLeadMailer({ SMTP_USER: 'mail@example.invalid', SMTP_PASS: 'synthetic-test-only', SMTP_HOST: 'smtp.example.invalid', SMTP_PORT: '587' });
    expect(transport.mock.calls[0]?.[0]).toMatchObject({ host: 'smtp.example.invalid', port: 587, secure: false, requireTLS: true });
  });

  it('processes startup backlog and successful HR/event requests without a cron call', async () => {
    const drain = vi.fn().mockResolvedValue({ sent: 1 });
    const dispatcher = createEmailDispatcher({}, async () => {}, drain);
    try {
      await dispatcher.wake();
      drain.mockClear();
      const handle = dispatcher.wrap(async () => new Response('{}', { status: 201 }));
      expect((await handle(new Request('https://example.invalid'))).status).toBe(201);
      await dispatcher.wake();
      expect(drain).toHaveBeenCalledWith(expect.anything(), expect.any(Function), 20);
    } finally { dispatcher.stop(); }
  });

  it('rechecks persisted retry jobs every minute even without another request', async () => {
    vi.useFakeTimers();
    const drain = vi.fn().mockResolvedValue({ sent: 0 });
    const dispatcher = createEmailDispatcher({}, async () => {}, drain);
    try {
      await dispatcher.wake();
      expect(drain).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(60000);
      expect(drain).toHaveBeenCalledTimes(2);
    } finally { dispatcher.stop(); }
  });

  it('serializes concurrent requests and wakes again when events commit during a send', async () => {
    let release: (() => void) | undefined;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const drain = vi.fn().mockImplementationOnce(() => blocked).mockResolvedValue({ sent: 0 });
    const dispatcher = createEmailDispatcher({}, async () => {}, drain);
    try {
      await Promise.resolve();
      const first = dispatcher.wake();
      const second = dispatcher.wake();
      expect(first).toBe(second);
      expect(drain).toHaveBeenCalledTimes(1);
      release?.();
      await first;
      expect(drain).toHaveBeenCalledTimes(2);
    } finally { dispatcher.stop(); }
  });

  it('does not send without SMTP configuration and contains queue failures', async () => {
    const drain = vi.fn().mockRejectedValue(new Error('synthetic queue failure'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const disabled = createEmailDispatcher({}, null, drain);
    await disabled.wake();
    expect(drain).not.toHaveBeenCalled();
    disabled.stop();
    const enabled = createEmailDispatcher({}, async () => {}, drain);
    try {
      await enabled.wake();
      expect(log).toHaveBeenCalledWith('hostinger email: queue-unavailable');
    } finally { enabled.stop(); }
  });
});