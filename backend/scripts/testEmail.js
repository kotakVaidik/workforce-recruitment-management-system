import dotenv from "dotenv";
import {
    verifySmtpConnection,
    createTransport,
} from "../services/emailService.js";

dotenv.config();

const maskEmail = (email) => {
    const [name, domain] = String(email).split("@");
    if (!domain) return "configured Gmail address";
    return `${name.slice(0, 2)}***@${domain}`;
};

const fromAddress = process.env.EMAIL_FROM || process.env.SMTP_USER;
const recipient = process.env.SMTP_USER;

if (!recipient) {
    console.error("SMTP_USER is missing. Email test was not sent.");
    process.exit(1);
}

try {
    await verifySmtpConnection();
    const transport = createTransport();

    const result = await transport.sendMail({
        from: fromAddress,
        to: recipient,
        subject: "Northstar SMTP test",
        text: "This is a test email from the Northstar HRMS email service.",
        html: `
            <h2>Northstar SMTP test</h2>
            <p>This is a test email from the Northstar HRMS email service.</p>
        `,
    });

    console.log(`SMTP verified and test email accepted for ${maskEmail(recipient)}.`);
    console.log(`Accepted recipients: ${result.accepted?.length || 0}`);
    transport.close();
} catch (error) {
    console.error(
        `Email test failed: ${error.code || "SMTP_DELIVERY_FAILED"}`
    );
    process.exit(1);
}
