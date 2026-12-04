const client = require('../config/cloudConfig');
const Transcription = require('../models/transcriptionModel');
const Patient = require('../models/patientModel');
const Consultation = require('../models/consultationModel');

const transcribeAudio = async (req, res) => {
  try {
    if (!req.file) {
      console.error('No file received in the request');
      return res.status(400).json({ error: 'No audio file uploaded' });
    }

    if (req.user.role !== 'doctor') {
      return res.status(403).json({ error: 'Access denied. Doctors only.' });
    }

    let patientId = req.body.patientId;
    let consultation;
    if (req.body.consultationId) {
      consultation = await Consultation.findOne({
        _id: req.body.consultationId,
        doctorId: req.user.id,
        status: 'in_progress'
      });
      if (!consultation) {
        return res.status(404).json({ error: 'Active consultation not found' });
      }
      if (patientId && patientId !== consultation.patientId.toString()) {
        return res.status(400).json({ error: 'Patient does not match the consultation' });
      }
      patientId = consultation.patientId;
    }

    if (patientId) {
      const patient = await Patient.findOne({
        _id: patientId,
        assignedDoctor: req.user.id
      }).select('_id');
      if (!patient) return res.status(404).json({ error: 'Patient not found' });
    }

    const audioBytes = req.file.buffer;
    // converting file into base64 if from front if it coming in base64 then dont need to convert 
    const audio = { content: audioBytes.toString('base64') };

    // Detect audio format based on file extension
    const fileExtension = req.file.originalname.split('.').pop().toLowerCase();
    let encoding = 'WEBM_OPUS'; // default
    let sampleRateHertz = 48000; // default

    // Adjust encoding and sample rate based on file type
    switch (fileExtension) {
      case 'wav':
        encoding = 'LINEAR16';
        // Try to detect sample rate from WAV header or use common values
        sampleRateHertz = 44100; // Most common for WAV files
        break;
      case 'mp3':
        encoding = 'MP3';
        sampleRateHertz = 44100; // Most common for MP3
        break;
      case 'flac':
        encoding = 'FLAC';
        sampleRateHertz = 44100;
        break;
      case 'webm':
        encoding = 'WEBM_OPUS';
        sampleRateHertz = 48000;
        break;
      case 'm4a':
        encoding = 'MP3'; // M4A often works with MP3 encoding
        sampleRateHertz = 44100;
        break;
      default:
        encoding = 'WEBM_OPUS';
        sampleRateHertz = 48000;
    }

    const config = {
      encoding: encoding,
      sampleRateHertz: sampleRateHertz,
      languageCode: 'en-US',
      enableAutomaticPunctuation: true,
      // Add alternative encodings for better compatibility
      alternativeLanguageCodes: ['en-US', 'en-GB']
    };

    console.log('Using config:', config);

    const [response] = await client.recognize({ audio, config });

    const transcription = response.results
      .map(result => result.alternatives[0].transcript)
      .join('\n');

    // Save transcription to database
    const transcriptionDoc = new Transcription({
      userId: req.user.id,
      patientId: patientId || null,
      consultationId: consultation?._id,
      originalFileName: req.file.originalname,
      transcript: transcription,
      audioFormat: fileExtension,
      status: 'completed'
    });

    await transcriptionDoc.save();

    if (consultation) {
      consultation.transcriptionId = transcriptionDoc._id;
      consultation.transcript = transcription;
      await consultation.save();
    }

    console.log('Transcription saved to database successfully');

    res.json({ 
      success: true, 
      transcript: transcription,
      transcriptionId: transcriptionDoc._id
    });

  } catch (error) {
    console.error('Transcription error:', error);
    
    // Provide more specific error messages
    if (error.code === 16) {
      return res.status(401).json({ 
        error: 'Authentication failed. Please check your Google Cloud credentials.',
        details: error.message 
      });
    }

    if (error.code === 3) {
      return res.status(400).json({ 
        error: 'Audio format not supported. Please try a different audio file.',
        details: error.message 
      });
    }

    res.status(500).json({ 
      error: 'Failed to transcribe audio',
      details: error.message 
    });
  }
};

// Get all transcriptions for a user
const getTranscriptions = async (req, res) => {
  try {
    const transcriptions = await Transcription.find({ userId: req.user.id })
      .populate('patientId', 'name email')
      .sort({ createdAt: -1 });

    res.json({ success: true, transcriptions });
  } catch (error) {
    console.error('Error fetching transcriptions:', error);
    res.status(500).json({ error: 'Failed to fetch transcriptions' });
  }
};

// Get a specific transcription
const getTranscriptionById = async (req, res) => {
  try {
    const transcription = await Transcription.findOne({
      _id: req.params.id,
      userId: req.user.id
    }).populate('patientId', 'name email');

    if (!transcription) {
      return res.status(404).json({ error: 'Transcription not found' });
    }

    res.json({ success: true, transcription });
  } catch (error) {
    console.error('Error fetching transcription:', error);
    res.status(500).json({ error: 'Failed to fetch transcription' });
  }
};

module.exports = { transcribeAudio, getTranscriptions, getTranscriptionById };
