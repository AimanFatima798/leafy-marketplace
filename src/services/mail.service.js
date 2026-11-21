import nodemailer from 'nodemailer';

export function createMailService(environment) {
  if (!environment.SMTP_HOST) {
    return {
      isConfigured: false,
      async sendPasswordReset() {
        throw new Error('Email delivery is not configured');
      },
    };
  }

  const transporter = nodemailer.createTransport({
    host: environment.SMTP_HOST,
    port: environment.SMTP_PORT,
    secure: environment.SMTP_SECURE,
    auth: {
      user: environment.SMTP_USER,
      pass: environment.SMTP_PASSWORD,
    },
  });

  return {
    isConfigured: true,
    async sendPasswordReset({ recipient, resetUrl }) {
      await transporter.sendMail({
        from: environment.SMTP_FROM,
        to: recipient,
        subject: 'Reset your Leafy password',
        text: `A password reset was requested for your Leafy account. Open this link within 30 minutes: ${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      });
    },
  };
}
