const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const Patient = require('../models/patientModel');
const { linkPatientAccount } = require('../services/patientAccountService');

const originalFindOne = Patient.findOne;

afterEach(() => {
  Patient.findOne = originalFindOne;
});

test('does not link an unverified patient account', async () => {
  Patient.findOne = () => {
    throw new Error('Database should not be queried for an unverified account');
  };

  assert.equal(await linkPatientAccount({ role: 'patient', emailVerified: false }), null);
});

test('links a verified account to its matching patient record', async () => {
  const patient = {
    linkedUser: undefined,
    saved: false,
    async save() {
      this.saved = true;
    }
  };
  Patient.findOne = () => ({
    collation: () => Promise.resolve(patient)
  });

  const user = {
    _id: { toString: () => 'user-id' },
    email: 'patient@example.com',
    emailVerified: true,
    role: 'patient'
  };

  assert.equal(await linkPatientAccount(user), patient);
  assert.equal(patient.linkedUser, user._id);
  assert.equal(patient.saved, true);
});

test('refuses to take over a patient record linked to another account', async () => {
  Patient.findOne = () => ({
    collation: () => Promise.resolve({
      linkedUser: { toString: () => 'other-user' }
    })
  });

  await assert.rejects(
    linkPatientAccount({
      _id: { toString: () => 'user-id' },
      email: 'patient@example.com',
      emailVerified: true,
      role: 'patient'
    }),
    { code: 'PATIENT_LINK_CONFLICT' }
  );
});
