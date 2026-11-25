# HealthSync Backend

HealthSync Backend is a REST API for a healthcare management application. It provides authentication, doctor-managed patient records, medical history tracking, audio transcription, and patient email communication.

## Features

- **Account authentication**
  - Doctor and patient account roles
  - Email/password signup and login
  - Password hashing with bcrypt
  - JWT-based API authentication
  - Google ID-token login and account creation
  - Email validation and basic password requirements

- **Patient management**
  - Create, list, retrieve, and update patient records
  - Associate patients with the doctor who created them
  - Prevent duplicate patient email addresses
  - Store patient contact details, age, gender, address, status, and timestamps
  - Add condition, diagnosis, and prescription entries to medical history
  - Restrict patient operations to authenticated doctors

- **Medical audio transcription**
  - Upload audio using multipart form data
  - Google Cloud Speech-to-Text recognition
  - Support for WAV, MP3, FLAC, WEBM, and M4A audio
  - Automatic punctuation in English (`en-US`) transcripts
  - Save original filename, format, status, patient association, and transcript
  - List transcriptions and retrieve individual transcription records
  - Isolate transcription records by authenticated user

- **Patient email**
  - Send Gmail-based emails to active patients assigned to a doctor
  - Retrieve active assigned patients for email selection
  - Verify that the target patient belongs to the authenticated doctor

- **API infrastructure**
  - Express 5 REST API
  - MongoDB persistence through Mongoose
  - Environment-based configuration
  - CORS support with separate development and production origins
  - Static `/uploads` route
  - Health check endpoint
  - JWT bearer-token middleware
  - Role checks for doctor-only operations

## Technology Stack

- Node.js
- Express 5
- MongoDB and Mongoose
- JSON Web Tokens
- bcrypt / bcryptjs
- Google Auth Library
- Google Cloud Speech-to-Text
- Multer
- Nodemailer
- CORS
- dotenv
- validator

## Project Structure

```text
.
|-- config/
|   |-- .env                    # Local environment configuration
|   |-- cloudConfig.js          # Google Cloud Speech client
|   `-- google-credentials.json # Google credentials file
|-- controllers/
|   |-- authController.js
|   |-- mailerController.js
|   |-- patientController.js
|   `-- transcribeController.js
|-- middleware/
|   `-- authMiddleware.js
|-- models/
|   |-- patientModel.js
|   |-- transcriptionModel.js
|   `-- userModel.js
|-- routes/
|   |-- authRoutes.js
|   |-- mailerRoutes.js
|   |-- patientRoutes.js
|   `-- transcribeRoutes.js
|-- uploads/
|-- server.js
`-- package.json
```

## Prerequisites

- Node.js 18 or later
- npm
- A MongoDB database
- A Google OAuth client ID for Google login
- Google Cloud Speech-to-Text credentials
- A Gmail account or app password for email delivery

## Installation

1. Install dependencies:

   ```bash
   npm install
   ```

2. Create `config/.env`:

   ```dotenv
   MONGO_URI=mongodb+srv://<username>:<password>@<cluster>/<database>?retryWrites=true&w=majority
   JWT_SECRET_KEY=<a-long-random-secret>
   GOOGLE_CLIENT_ID=<google-oauth-client-id>
   GOOGLE_APPLICATION_CREDENTIALS=<absolute-path-to-google-credentials.json>
   EMAIL_USER=<gmail-address>
   EMAIL_PASS=<gmail-app-password>
   AUTH_HEADER=authorization
   NODE_ENV=development
   PORT=5000
   ```

3. Place the Google Cloud service-account JSON file at `config/google-credentials.json`, or set `GOOGLE_APPLICATION_CREDENTIALS` to its absolute path.

4. Start the server:

   ```bash
   npm start
   ```

   For development with automatic restart:

   ```bash
   npm run dev
   ```

The API is available at `http://localhost:5000` by default.

> Never commit `.env` files, Google credentials, JWT secrets, database passwords, or email app passwords. The repository `.gitignore` already excludes these sensitive files.

## Environment Variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGO_URI` | Yes | MongoDB connection string |
| `JWT_SECRET_KEY` | Yes | Signs and verifies JWT access tokens |
| `GOOGLE_CLIENT_ID` | For Google login | Verifies Google ID tokens |
| `GOOGLE_APPLICATION_CREDENTIALS` | Optional | Absolute path to Google Cloud credentials; defaults to `config/google-credentials.json` |
| `EMAIL_USER` | For email | Gmail account used as the sender |
| `EMAIL_PASS` | For email | Gmail app password used by Nodemailer |
| `AUTH_HEADER` | Optional | Authorization header name; defaults to `authorization` |
| `NODE_ENV` | Optional | Development or production CORS mode |
| `PORT` | Optional | HTTP port; defaults to `5000` |

## Authentication

Protected endpoints require a bearer token:

```http
Authorization: Bearer <jwt-token>
```

The token is returned by signup, login, and Google login.

## API Endpoints

### Health

| Method | Endpoint | Authentication | Description |
| --- | --- | --- | --- |
| `GET` | `/health` | No | Check API availability |

### Authentication

| Method | Endpoint | Authentication | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/signup` | No | Create a doctor or patient account |
| `POST` | `/api/auth/login` | No | Login with email and password |
| `POST` | `/api/auth/googleLogin` | No | Login or register with a Google ID token |

Example signup body:

```json
{
  "name": "Dr. John Smith",
  "email": "doctor@example.com",
  "password": "password123",
  "role": "doctor"
}
```

Google login body:

```json
{
  "token": "<google-id-token>",
  "role": "doctor"
}
```

`role` is required when Google login creates a new user.

### Patients

All patient endpoints require authentication. Patient listing and updates are restricted to doctors and are scoped to patients assigned to the authenticated doctor.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/patients` | Get all assigned patients |
| `GET` | `/api/patients/:id` | Get an assigned patient by ID |
| `POST` | `/api/patients` | Create a patient |
| `PUT` | `/api/patients/:id` | Update a patient |
| `POST` | `/api/patients/:id/medical-history` | Add a medical history entry |

Example create-patient body:

```json
{
  "name": "John Doe",
  "email": "john.doe@example.com",
  "phone": "+1234567890",
  "age": 35,
  "gender": "male",
  "address": {
    "street": "123 Main Street",
    "city": "New York",
    "state": "NY",
    "zipCode": "10001",
    "country": "USA"
  }
}
```

Example medical-history body:

```json
{
  "condition": "Hypertension",
  "diagnosis": "High blood pressure",
  "prescription": "Lisinopril 10 mg daily"
}
```

### Audio Transcription

All transcription endpoints require authentication.

| Method | Endpoint | Description |
| --- | --- | --- |
| `POST` | `/api/transcribe` | Upload and transcribe audio |
| `GET` | `/api/transcribe` | Get all transcriptions for the authenticated user |
| `GET` | `/api/transcribe/:id` | Get a transcription by ID |

Upload an audio file with the field name `audio`. A `patientId` may optionally be included in multipart form data.

Example request:

```bash
curl -X POST http://localhost:5000/api/transcribe \
  -H "Authorization: Bearer <jwt-token>" \
  -F "audio=@consultation.wav" \
  -F "patientId=<patient-id>"
```

Supported formats:

- WAV: `LINEAR16`, 44.1 kHz
- MP3: `MP3`, 44.1 kHz
- FLAC: `FLAC`, 44.1 kHz
- WEBM: `WEBM_OPUS`, 48 kHz
- M4A: `MP3`, 44.1 kHz

### Email

All email endpoints require authentication and the `doctor` role.

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/api/mail/patients` | Get active, assigned patients for email selection |
| `POST` | `/api/mail` | Send an email to an assigned patient |

Example email body:

```json
{
  "patientId": "<patient-id>",
  "subject": "Appointment Reminder",
  "text": "Dear John, this is a reminder for your appointment tomorrow."
}
```

## Data Models

### User

- Name
- Unique email
- Hashed password
- Role: `doctor` or `patient`
- Optional Google ID

### Patient

- Name and unique email
- Phone, age, and gender
- Address
- Medical history entries
- Assigned doctor
- Status: `active`, `inactive`, or `discharged`
- Creation and update timestamps

### Transcription

- User ID
- Optional patient ID
- Original filename
- Transcript text
- Audio format
- Optional duration
- Status: `pending`, `completed`, or `failed`
- Creation and update timestamps

## Production Deployment

Set all required environment variables in the hosting platform. The server listens on `process.env.PORT`, falling back to port `5000`.

In production (`NODE_ENV=production`), CORS is currently configured for the hosted backend origin. Update the `origin` array in `server.js` to include the deployed frontend origin before deployment.

The live API URL used by the project testing guide is:

```text
https://healthsync-backend-2qcw.onrender.com
```
