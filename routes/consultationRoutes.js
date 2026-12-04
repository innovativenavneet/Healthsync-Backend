const express = require('express');
const {
  completeConsultation,
  getConsultationById,
  getConsultations,
  updateConsultation
} = require('../controllers/consultationController');
const { requireAuth } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireAuth);
router.get('/', getConsultations);
router.get('/:id', getConsultationById);
router.put('/:id', updateConsultation);
router.post('/:id/complete', completeConsultation);

module.exports = router;
