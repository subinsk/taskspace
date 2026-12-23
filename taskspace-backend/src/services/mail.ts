import nodemailer from 'nodemailer';
import { config } from '../config';

function connect(address: string) {
    const url = new URL(address);
    const secure = url.protocol === 'smtps:';
    return nodemailer.createTransport({
        host: url.hostname,
        port: Number(url.port) || (secure ? 465 : 587),
        secure,
        auth: url.username ? { user: decodeURIComponent(url.username), pass: decodeURIComponent(url.password) } : undefined,
        // The defaults wait for minutes, e.g. when the host blocks the port
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
    });
}

const transport = config.smtpUrl ? connect(config.smtpUrl) : null;

export const mailer = {
    /** Without SMTP settings, development prints emails instead of sending them. */
    available: transport !== null || !config.isProduction,

    async send(to: string, subject: string, text: string): Promise<void> {
        if (transport) await transport.sendMail({ from: config.emailFrom, to, subject, text });
        else console.log(`Email to ${to}: ${subject}\n${text}`);
    },
};
