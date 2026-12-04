const Patient = require('../models/patientModel');
const Consultation = require('../models/consultationModel');
const { sendEmail } = require('../services/emailService');

const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
})[character]);

const getConsultations = async (req, res) => {
  try {
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const filter = { doctorId: req.user.id };
    if (req.query.patientId) {
      const patient = await Patient.findOne({
        _id: req.query.patientId,
        assignedDoctor: req.user.id
      }).select('_id');
      if (!patient) return res.status(404).json({ error: 'Patient not found' });
      filter.patientId = patient._id;
    }

    const consultations = await Consultation.find(filter)
      .populate('patientId', 'name email')
      .populate('transcriptionId', 'transcript createdAt')
      .sort({ createdAt: -1 });
    res.json({ success: true, consultations });
  } catch (error) {
    console.error('Error fetching consultations:', error);
    res.status(500).json({ error: 'Failed to fetch consultations' });
  }
};

const getConsultationById = async (req, res) => {
  try {
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const consultation = await Consultation.findOne({
      _id: req.params.id,
      doctorId: req.user.id
    }).populate('patientId', 'name email representativeEmail')
      .populate('transcriptionId', 'transcript createdAt');
    if (!consultation) return res.status(404).json({ error: 'Consultation not found' });

    res.json({ success: true, consultation });
  } catch (error) {
    console.error('Error fetching consultation:', error);
    res.status(500).json({ error: 'Failed to fetch consultation' });
  }
};

const updateConsultation = async (req, res) => {
  try {
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const consultation = await Consultation.findOne({
      _id: req.params.id,
      doctorId: req.user.id,
      status: 'in_progress'
    });
    if (!consultation) return res.status(404).json({ error: 'Active consultation not found' });

    const { symptoms, diagnosis, notes, prescriptions } = req.body;
    if (symptoms !== undefined) consultation.symptoms = symptoms;
    if (diagnosis !== undefined) consultation.diagnosis = diagnosis;
    if (notes !== undefined) consultation.notes = notes;
    if (prescriptions !== undefined) consultation.prescriptions = prescriptions;

    await consultation.save();
    res.json({ success: true, consultation });
  } catch (error) {
    console.error('Error updating consultation:', error);
    const isValidationError = ['ValidationError', 'CastError'].includes(error.name);
    res.status(isValidationError ? 400 : 500).json({
      error: isValidationError ? 'Invalid consultation data' : 'Failed to update consultation'
    });
  }
};

const checkInPatient = async (req, res) => {
  try {
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const patient = await Patient.findOne({
      _id: req.params.id,
      assignedDoctor: req.user.id,
      status: 'active'
    }).select('name email');
    if (!patient) return res.status(404).json({ error: 'Active patient not found' });

    const existing = await Consultation.findOne({
      doctorId: req.user.id,
      patientId: patient._id,
      status: 'in_progress'
    }).select('_id');
    if (existing) {
      return res.status(409).json({
        error: 'This patient already has an active consultation',
        consultationId: existing._id
      });
    }

    const consultation = await Consultation.create({
      doctorId: req.user.id,
      patientId: patient._id
    });
    const io = req.app.get('io');
    io?.to(`doctor:${req.user.id}`).emit('patient:checked-in', {
      consultationId: consultation._id,
      patient: { id: patient._id, name: patient.name },
      checkedInAt: consultation.checkedInAt
    });

    res.status(201).json({ success: true, consultation });
  } catch (error) {
    console.error('Patient check-in failed:', error);
    res.status(500).json({ error: 'Failed to check in patient' });
  }
};

const sendConsultationReport = async (consultation, patient) => {
  const medicationRows = consultation.prescriptions.map((prescription) => `
    <tr>
      <td>${escapeHtml(prescription.medication)}</td>
      <td>${escapeHtml(prescription.dosage)}</td>
      <td>${escapeHtml(prescription.frequency)}</td>
      <td>${escapeHtml(prescription.duration)}</td>
      <td>${escapeHtml(prescription.instructions)}</td>
    </tr>`).join('');
  const prescriptions = medicationRows
    ? `<table border="1" cellpadding="6" cellspacing="0"><thead><tr><th>Medication</th><th>Dosage</th><th>Frequency</th><th>Duration</th><th>Instructions</th></tr></thead><tbody>${medicationRows}</tbody></table>`
    : '<p>No prescriptions recorded.</p>';
  const html = `
    <h1>Consultation report</h1>
    <p>Patient: ${escapeHtml(patient.name)}</p>
    <p>Completed: ${escapeHtml(consultation.completedAt?.toISOString())}</p>
    <h2>Symptoms</h2><p>${escapeHtml(consultation.symptoms)}</p>
    <h2>Diagnosis</h2><p>${escapeHtml(consultation.diagnosis)}</p>
    <h2>Notes</h2><p>${escapeHtml(consultation.notes)}</p>
    <h2>Transcript</h2><p>${escapeHtml(consultation.transcript)}</p>
    <h2>Prescriptions</h2>${prescriptions}`;

  await sendEmail({
    to: patient.representativeEmail,
    subject: `HealthSync consultation report for ${patient.name}`,
    html
  });
};

const completeConsultation = async (req, res) => {
  try {
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const consultation = await Consultation.findOne({
      _id: req.params.id,
      doctorId: req.user.id
    });
    if (!consultation) return res.status(404).json({ error: 'Consultation not found' });

    const patient = await Patient.findOne({
      _id: consultation.patientId,
      assignedDoctor: req.user.id
    });
    if (!patient) return res.status(404).json({ error: 'Patient not found' });
    if (!patient.representativeEmail) {
      return res.status(400).json({ error: 'Add a representative email to the patient record before completing the consultation' });
    }

    if (consultation.status === 'in_progress') {
      consultation.status = 'completed';
      consultation.completedAt = new Date();
      await consultation.save();
    }
    if (consultation.reportSentAt) {
      return res.json({ success: true, consultation, reportSent: true });
    }

    try {
      await sendConsultationReport(consultation, patient);
      consultation.reportSentAt = new Date();
      await consultation.save();
    } catch (emailError) {
      console.error('Consultation report email failed:', emailError);
      return res.status(502).json({
        error: 'Consultation was completed, but the report email failed. Retry this endpoint after checking email configuration.',
        consultationId: consultation._id,
        reportSent: false
      });
    }

    res.json({ success: true, consultation, reportSent: true });
  } catch (error) {
    console.error('Consultation completion failed:', error);
    res.status(500).json({ error: 'Failed to complete consultation' });
  }
};

module.exports = {
  checkInPatient,
  completeConsultation,
  getConsultationById,
  getConsultations,
  updateConsultation
};
