import nodemailer from "nodemailer";

const smtpConfigurationError = () => {
    const error = new Error(
        "Email delivery is not configured."
    );
    error.status = 503;
    error.code = "SMTP_NOT_CONFIGURED";
    return error;
};

export const createTransport = () => {
    const required = ["SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS"];
    const missing = required.filter((key) => !process.env[key]);
    if (missing.length > 0) {
        throw smtpConfigurationError();
    }

    return nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT),
        secure: process.env.SMTP_SECURE === "true",
        pool: true,
        maxConnections: 3,
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
        },
    });
};

export const verifySmtpConnection = async () => {
    const transport = createTransport();
    try {
        await transport.verify();
    } catch (error) {
        throw smtpDeliveryError(error);
    } finally {
        transport.close();
    }
};

const smtpDeliveryError = (error) => {
    const deliveryError = new Error(
        "Email delivery is temporarily unavailable."
    );
    deliveryError.status = 502;
    deliveryError.code =
        error?.code === "EAUTH"
            ? "SMTP_AUTH_FAILED"
            : error?.code === "ETIMEDOUT"
                ? "SMTP_TIMEOUT"
                : "SMTP_DELIVERY_FAILED";
    return deliveryError;
};

const sendMailSafely = async (transport, options) => {
    try {
        return await transport.sendMail(options);
    } catch (error) {
        throw smtpDeliveryError(error);
    }
};

const template = (title, otp, purposeText) => `
<!doctype html><html><body style="margin:0;background:#f5f7fa;font-family:Arial,sans-serif;color:#1e293b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #dde6f0;border-radius:12px">
<tr><td style="padding:28px;border-bottom:1px solid #edf2f7"><strong style="color:#142b4a;font-size:20px">Northstar</strong></td></tr>
<tr><td style="padding:32px">
<h1 style="font-size:22px;margin:0 0 12px">${title}</h1>
<p style="color:#64748b;line-height:1.6">${purposeText}</p>
<div style="margin:24px 0;padding:18px;text-align:center;background:#eff6ff;border-radius:8px">
<span style="font-size:32px;font-weight:700;letter-spacing:10px;color:#142b4a">${otp}</span>
</div>
<p style="color:#64748b;line-height:1.6">This code expires in 5 minutes. Never share this code with anyone.</p>
</td></tr></table></td></tr></table></body></html>`;

const noticeTemplate = (title, message) => `
<!doctype html><html><body style="margin:0;background:#f5f7fa;font-family:Arial,sans-serif;color:#1e293b">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table width="520" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #dde6f0;border-radius:12px">
<tr><td style="padding:28px;border-bottom:1px solid #edf2f7"><strong style="color:#142b4a;font-size:20px">Northstar</strong></td></tr>
<tr><td style="padding:32px"><h1 style="font-size:22px;margin:0 0 12px">${title}</h1>
<p style="color:#64748b;line-height:1.6">${message}</p>
</td></tr></table></td></tr></table></body></html>`;

export const sendOtpEmail = async ({ email, otp, purpose }) => {
    const transport = createTransport();
    const copy = {
        registration: ["Verify your Northstar account", "Use this code to verify your email and complete account registration."],
        login: ["Verify your Northstar sign-in", "Use this code to complete secure sign-in to your account."],
        password_reset: ["Reset your Northstar password", "Use this code to verify your request to reset your password."],
    };
    const [subject, text] = copy[purpose];
    await sendMailSafely(transport, {
        from: process.env.EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject,
        text: `${text}\n\nYour verification code: ${otp}\nThis code expires in 5 minutes.\nNever share this code with anyone.`,
        html: template(subject, otp, text),
    });
};

export const sendPasswordChangedEmail = async (email) => {
    const transport = createTransport();
    await sendMailSafely(transport, {
        from: process.env.EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject: "Your Northstar password was changed",
        text: "Your Northstar password was changed successfully. If you did not make this change, contact your administrator immediately.",
        html: noticeTemplate(
            "Password changed",
            "Your Northstar password was changed successfully. If you did not make this change, contact your administrator immediately."
        ),
    });
};

export const sendAccountInvitation = async ({ email, role, inviteUrl }) => {
    const transport = createTransport();
    const roleLabel = role === "employee" ? "Employee" : "Manager";
    const message = `You have been invited to create a Northstar ${roleLabel.toLowerCase()} account. This invitation expires in 48 hours.`;
    await sendMailSafely(transport, {
        from: process.env.EMAIL_FROM || process.env.SMTP_USER,
        to: email,
        subject: `Your Northstar ${roleLabel} invitation`,
        text: `${message}\n\nComplete registration here: ${inviteUrl}\n\nIf you were not expecting this invitation, you can ignore this email.`,
        html: noticeTemplate(
            `${roleLabel} account invitation`,
            `${message}<p style="margin-top:24px"><a href="${inviteUrl}" style="display:inline-block;padding:12px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:6px">Complete registration</a></p><p>If you were not expecting this invitation, you can ignore this email.</p>`
        ),
    });
};
