const Patient = require('../models/patientModel');

const linkPatientAccount = async (user) => {
  if (user.role !== 'patient' || user.emailVerified !== true) return null;

  const patient = await Patient.findOne({ email: user.email.toLowerCase() })
    .collation({ locale: 'en', strength: 2 });
  if (!patient) return null;

  if (patient.linkedUser && patient.linkedUser.toString() !== user._id.toString()) {
    const error = new Error('Patient record is already linked to another account');
    error.code = 'PATIENT_LINK_CONFLICT';
    throw error;
  }

  patient.linkedUser = user._id;
  await patient.save();
  return patient;
};

module.exports = { linkPatientAccount };
