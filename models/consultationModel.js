const mongoose = require('mongoose');

const consultationSchema = new mongoose.Schema({
  doctorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  patientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Patient',
    required: true,
    index: true
  },
  transcriptionId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Transcription'
  },
  transcript: String,
  symptoms: String,
  diagnosis: String,
  notes: String,
  prescriptions: [{
    medication: { type: String, required: true },
    dosage: String,
    frequency: String,
    duration: String,
    instructions: String
  }],
  status: {
    type: String,
    enum: ['in_progress', 'completed'],
    default: 'in_progress',
    index: true
  },
  checkedInAt: {
    type: Date,
    default: Date.now
  },
  completedAt: Date,
  reportSentAt: Date
}, { timestamps: true });

module.exports = mongoose.model('Consultation', consultationSchema);
