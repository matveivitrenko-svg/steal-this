import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { sendTransactionalEmail } from '../server/email.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('Resend gets the temporary test sender and support Reply-To', async () => {
  let requestUrl;
  let requestBody;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    requestBody = JSON.parse(options.body);
    return new Response(JSON.stringify({ id: 're_test_message' }), { status: 200 });
  };

  await sendTransactionalEmail(
    {
      resendApiKey: 're_test_key',
      emailFrom: 'onboarding@resend.dev',
      emailReplyTo: 'stealthissupport@gmail.com',
    },
    {
      to: 'buyer@example.test',
      subject: 'Confirm your email',
      html: '<p>Confirm</p>',
      text: 'Confirm',
    },
  );

  assert.equal(requestUrl, 'https://api.resend.com/emails');
  assert.equal(requestBody.from, 'onboarding@resend.dev');
  assert.deepEqual(requestBody.to, ['buyer@example.test']);
  assert.equal(requestBody.reply_to, 'stealthissupport@gmail.com');
});

test('Resend rejection remains actionable and does not look like a successful send', async () => {
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ name: 'validation_error', message: 'Domain is not verified' }), { status: 403 });

  await assert.rejects(
    sendTransactionalEmail(
      { resendApiKey: 're_test_key', emailFrom: 'onboarding@resend.dev', emailReplyTo: 'stealthissupport@gmail.com' },
      { to: 'buyer@example.test', subject: 'Confirm', html: '<p>Confirm</p>', text: 'Confirm' },
    ),
    (error) => {
      assert.equal(error.code, 'EMAIL_DELIVERY_FAILED');
      assert.match(error.message, /Resend HTTP 403: Domain is not verified/);
      return true;
    },
  );
});
