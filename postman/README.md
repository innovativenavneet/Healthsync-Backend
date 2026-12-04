# HealthSync Backend Postman Guide

Import `HealthSync-Backend.postman_collection.json` and
`HealthSync-Backend.postman_environment.json` into Postman, then select the
**HealthSync Backend - Local** environment. The environment targets
`http://localhost:5000`; change `baseUrl` to
`https://healthsync-backend-2qcw.onrender.com` to intentionally test the
deployed API.

## Before testing

1. Run the backend and make sure MongoDB, JWT, Google Speech-to-Text, and email
   configuration are set up for the server.
2. Set `doctorEmail` to a new email address. To test patient account linking,
   set `patientEmail` to a real inbox you can access. Set `representativeEmail`
   to an inbox you control for the consultation report.
3. Use **Auth → Sign up (doctor)**. A successful response saves `doctorToken`
   automatically in the selected Postman environment.
4. Create a patient with the same `patientEmail` that will be used to create
   the patient's login. Patient emails must be unique.
5. To test patient self-service, sign up as that patient, copy the emailed
   verification token into `verificationToken`, call **Verify email**, then
   call **Patient records → Get my record**. The signup/login requests save
   tokens to `patientToken` or `doctorToken` based on the returned role.

Postman requests use synthetic example content. Do not send real patient
information to an unapproved test server or email recipient.

## Endpoint reference

`{{baseUrl}}` is the server origin. Authenticated calls use a Bearer JWT. The
collection uses `doctorToken` for clinician operations and `patientToken` for
patient account operations.

| Method and path | Access | Purpose and input |
|---|---|---|
| `GET /health` | Public | Server health response. |
| `POST /api/auth/signup` | Public | Create a `doctor` or `patient`; body: `name`, `email`, `password`, `role`. Patient signup emails a verification token. |
| `POST /api/auth/login` | Public | Body: `email`, `password`; returns a JWT and `verificationRequired` for an unverified patient. |
| `POST /api/auth/googleLogin` | Public | Body: Google ID token as `token`, and `role` for new accounts. Google must report a verified email. |
| `POST /api/auth/verify-email` | Public | Body: `{ "token": "..." }`. Verifies a patient email and links a matching patient record. |
| `POST /api/auth/resend-verification` | Patient JWT | Sends another verification token; limited to one request per minute. |
| `GET /api/patients/me` | Verified patient JWT | Returns the signed-in patient's linked record and completed consultations. |
| `GET /api/patients` | Doctor JWT | Lists patients assigned to the signed-in doctor. |
| `GET /api/patients/:id` | Assigned doctor JWT | Gets one patient record. |
| `POST /api/patients` | Doctor JWT | Creates a patient. Required: `name`, `email`; optional: `phone`, `age`, `dateOfBirth`, `gender`, `address`, `emergencyContact`, `representativeEmail`. |
| `PUT /api/patients/:id` | Assigned doctor JWT | Updates supported patient fields, including `representativeEmail` and `status`. A linked patient's email cannot be changed here. |
| `POST /api/patients/:id/medical-history` | Assigned doctor JWT | Required: `condition`, `diagnosis`; optional: `treatment` or `prescription`, `date`. |
| `POST /api/patients/:id/check-in` | Assigned doctor JWT | Creates an in-progress consultation and emits `patient:checked-in` to the doctor's Socket.IO room. Body not required. |
| `GET /api/transcribe` | JWT | Lists transcriptions belonging to the signed-in user. |
| `GET /api/transcribe/:id` | Owning user JWT | Gets one of the signed-in user's transcriptions. |
| `POST /api/transcribe` | Doctor JWT | Multipart form: required file field `audio`; optional text fields `patientId` and `consultationId`. A linked consultation must be active and owned by the doctor. |
| `GET /api/mail/patients` | Doctor JWT | Lists active assigned patients and their configured representative email addresses. |
| `POST /api/mail` | Assigned doctor JWT | Sends a plain-text email to the patient's own email. Body: `patientId`, `subject`, `text`. |
| `GET /api/consultations` | Doctor JWT | Lists the doctor's consultations. Add `?patientId={{patientId}}` to filter by patient. |
| `GET /api/consultations/:id` | Owning doctor JWT | Gets a consultation and its linked patient/transcription details. |
| `PUT /api/consultations/:id` | Owning doctor JWT | Updates an active consultation: `symptoms`, `diagnosis`, `notes`, `prescriptions`. |
| `POST /api/consultations/:id/complete` | Owning doctor JWT | Completes the visit and emails an HTML report to `representativeEmail`. Set that address on the patient first. Retry this endpoint if the response reports email delivery failed. |

### Consultation update example

```json
{
  "symptoms": "Headache and fever",
  "diagnosis": "Doctor-entered assessment",
  "notes": "Follow-up in one week",
  "prescriptions": [
    {
      "medication": "Example medicine",
      "dosage": "1 tablet",
      "frequency": "Daily",
      "duration": "5 days",
      "instructions": "Take with food"
    }
  ]
}
```

### Socket.IO patient check-in event

Socket.IO is not an HTTP request in the collection. Connect to the same API
origin with the doctor's JWT, then listen for the event:

```javascript
const socket = io(baseUrl, { auth: { token: doctorToken } });
socket.on('patient:checked-in', ({ consultationId, patient, checkedInAt }) => {
  // The client may begin its recording flow after microphone permission is granted.
});
```

The event contains the consultation ID, patient ID/name, and check-in time.
The browser client must handle microphone permission and upload the resulting
audio to `POST /api/transcribe`.

## Test order

1. Health → Check health
2. Auth → Sign up (doctor), or Auth → Login
3. Patients → Create patient
4. Patients → Check in patient
5. Consultations → Update consultation
6. Transcriptions → Transcribe audio (select a local audio file in Postman)
7. Consultations → Complete consultation and send report
8. Auth → Sign up (patient), verify the email, then Patient records → Get my record

Postman automatically stores the doctor/patient JWTs and returned patient,
consultation, and transcription IDs in environment variables.

## Common responses

- `400`: invalid/missing input, unverified/expired email token, or missing
  representative address when completing a visit.
- `401`: missing/invalid JWT or invalid credentials.
- `403`: wrong role or an unverified patient account. Inaccessible records return `404`.
- `404`: requested record does not exist or is not owned by the caller.
- `409`: patient already has an active consultation, or patient record is
  linked to another account.
- `429`: verification email resend cooldown.
- `502`: visit is saved as completed, but report email delivery failed; retry
  after correcting server email configuration.

Configure `CLIENT_ORIGINS` on the server for the frontend's comma-separated
origins if you also want to test Socket.IO from a browser app.
