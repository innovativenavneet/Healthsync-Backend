const Patient = require('../models/patientModel');
const User = require('../models/userModel');
const Consultation = require('../models/consultationModel');
const validator = require('validator');

const getMyPatientRecord = async (req, res) => {
  try {
    if (req.user.role !== 'patient') {
      return res.status(403).json({ error: 'Access denied. Patients only.' });
    }

    const user = await User.findById(req.user.id);
    if (!user || user.emailVerified !== true) {
      return res.status(403).json({ error: 'Verify your email before accessing your patient record.' });
    }

    const patient = await Patient.findOne({ linkedUser: user._id })
      .populate('assignedDoctor', 'name email');
    if (!patient) {
      return res.status(404).json({ error: 'No patient record is linked to this account.' });
    }

    const consultations = await Consultation.find({
      patientId: patient._id,
      status: 'completed'
    }).sort({ completedAt: -1 });

    res.json({ success: true, patient, consultations });
  } catch (error) {
    console.error('Error fetching patient account record:', error);
    res.status(500).json({ error: 'Failed to fetch patient record' });
  }
};

// Get all patients (for doctors)
const getPatients = async (req, res) => {
  try {
    // Check if user is a doctor
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const patients = await Patient.find({ assignedDoctor: req.user.id })
      .populate('assignedDoctor', 'name email')
      .sort({ createdAt: -1 });

    res.json({ success: true, patients });
  } catch (error) {
    console.error('Error fetching patients:', error);
    res.status(500).json({ error: 'Failed to fetch patients' });
  }
};

// Get a specific patient
const getPatientById = async (req, res) => {
  try {
    const patient = await Patient.findOne({
      _id: req.params.id,
      assignedDoctor: req.user.id
    }).populate('assignedDoctor', 'name email');

    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    res.json({ success: true, patient });
  } catch (error) {
    console.error('Error fetching patient:', error);
    res.status(500).json({ error: 'Failed to fetch patient' });
  }
};

// Create a new patient
const createPatient = async (req, res) => {
  try {
    // Check if user is a doctor
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const { name, email, phone, age, dateOfBirth, gender, address, emergencyContact, representativeEmail } = req.body;

    if (!name || !email) {
      return res.status(400).json({ error: 'Name and email are required' });
    }
    if (!validator.isEmail(email)) {
      return res.status(400).json({ error: 'Invalid patient email format' });
    }
    if (representativeEmail && !validator.isEmail(representativeEmail)) {
      return res.status(400).json({ error: 'Invalid representative email format' });
    }

    // Check if patient with this email already exists
    const normalizedEmail = email.trim().toLowerCase();
    const existingPatient = await Patient.findOne({ email: normalizedEmail });
    if (existingPatient) {
      return res.status(400).json({ error: 'Patient with this email already exists' });
    }

    try {
      const indexes = await Patient.collection.indexes();
      if (indexes.some(index => index.name === 'firebaseUid_1')) {
        await Patient.collection.dropIndex('firebaseUid_1');
        console.log('Removed obsolete MongoDB index: firebaseUid_1');
      }
    } catch (error) {
      if (error.code !== 26) throw error;
    }

    const linkedUser = await User.findOne({
      email: normalizedEmail,
      role: 'patient',
      emailVerified: true
    });

    const patient = new Patient({
      name,
      email: normalizedEmail,
      linkedUser: linkedUser?._id,
      phone,
      age,
      dateOfBirth,
      gender,
      address,
      emergencyContact,
      representativeEmail: representativeEmail?.trim().toLowerCase(),
      assignedDoctor: req.user.id
    });

    await patient.save();

    res.status(201).json({ 
      success: true, 
      message: 'Patient created successfully',
      patient 
    });
  } catch (error) {
    console.error('Error creating patient:', error);
    res.status(500).json({ error: 'Failed to create patient' });
  }
};

// Update a patient
const updatePatient = async (req, res) => {
  try {
    // Check if user is a doctor
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const patient = await Patient.findOne({ _id: req.params.id, assignedDoctor: req.user.id });

    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    const { name, email, phone, age, dateOfBirth, gender, address, emergencyContact, representativeEmail, status } = req.body;
    if (representativeEmail && !validator.isEmail(representativeEmail)) {
      return res.status(400).json({ error: 'Invalid representative email format' });
    }
    if (email !== undefined) {
      if (patient.linkedUser) {
        return res.status(400).json({ error: 'Cannot change email for a patient account that is already linked' });
      }
      if (!validator.isEmail(email)) {
        return res.status(400).json({ error: 'Invalid patient email format' });
      }
      const duplicate = await Patient.findOne({ email: email.trim().toLowerCase(), _id: { $ne: patient._id } });
      if (duplicate) return res.status(400).json({ error: 'Patient with this email already exists' });
      patient.email = email.trim().toLowerCase();
    }
    if (name !== undefined) patient.name = name;
    if (phone !== undefined) patient.phone = phone;
    if (age !== undefined) patient.age = age;
    if (dateOfBirth !== undefined) patient.dateOfBirth = dateOfBirth;
    if (gender !== undefined) patient.gender = gender;
    if (address !== undefined) patient.address = address;
    if (emergencyContact !== undefined) patient.emergencyContact = emergencyContact;
    if (representativeEmail !== undefined) {
      patient.representativeEmail = representativeEmail ? representativeEmail.trim().toLowerCase() : undefined;
    }
    if (status !== undefined) {
      if (!['active', 'inactive', 'discharged'].includes(status)) {
        return res.status(400).json({ error: 'Invalid patient status' });
      }
      patient.status = status;
    }
    patient.updatedAt = Date.now();
    await patient.save();

    res.json({ 
      success: true, 
      message: 'Patient updated successfully',
      patient 
    });
  } catch (error) {
    console.error('Error updating patient:', error);
    res.status(500).json({ error: 'Failed to update patient' });
  }
};

// Add medical history to a patient
const addMedicalHistory = async (req, res) => {
  try {
    // Check if user is a doctor
    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    const { condition, diagnosis, prescription, treatment, date } = req.body;

    if (!condition || !diagnosis) {
      return res.status(400).json({ error: 'Condition and diagnosis are required' });
    }

    const patient = await Patient.findOneAndUpdate(
      { _id: req.params.id, assignedDoctor: req.user.id },
      {
        $push: {
          medicalHistory: {
            condition,
            diagnosis,
            prescription: prescription || treatment || '',
            treatment: treatment || prescription || '',
            date: date || new Date()
          }
        },
        updatedAt: Date.now()
      },
      { new: true }
    );

    if (!patient) {
      return res.status(404).json({ error: 'Patient not found' });
    }

    res.json({ 
      success: true, 
      message: 'Medical history added successfully',
      patient 
    });
  } catch (error) {
    console.error('Error adding medical history:', error);
    res.status(500).json({ error: 'Failed to add medical history' });
  }
};

module.exports = { 
  getMyPatientRecord,
  getPatients, 
  getPatientById, 
  createPatient, 
  updatePatient, 
  addMedicalHistory 
};
  