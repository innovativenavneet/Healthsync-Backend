const nodemailer = require('nodemailer');

let transporter;

const getTransporter = () => {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    throw new Error('EMAIL_USER and EMAIL_PASS must be configured');
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
      }
    });
  }

  return transporter;
};

const sendEmail = async (options) => getTransporter().sendMail({
  ...options,
  from: options.from || process.env.EMAIL_USER
});

module.exports = { sendEmail };
