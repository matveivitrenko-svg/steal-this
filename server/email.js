export function emailIsConfigured(cfg) {
  return Boolean(cfg.resendApiKey && cfg.emailFrom);
}

export async function sendTransactionalEmail(cfg, { to, subject, html, text }) {
  if (!emailIsConfigured(cfg)) {
    const error = new Error('Почтовый сервис не настроен.');
    error.code = 'EMAIL_NOT_CONFIGURED';
    throw error;
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.resendApiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: cfg.emailFrom,
      to: [to],
      subject,
      html,
      text,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const error = new Error('Почтовый сервис не смог отправить письмо.');
    error.code = 'EMAIL_DELIVERY_FAILED';
    throw error;
  }
}
