---
name: doctor-receptionist
description: 11-agent DOCTOR-Receptionist Vapi Squad for Apex Care Medical Center — real-time clinical intake, triage routing, specialty booking, prescription refills, insurance verification, and warm Squad transfers.
---

# DOCTOR-Receptionist Squad Skill

## Architecture
- **Squad Name:** `DOCTOR-Receptionist`
- **Webhook Endpoint:** `https://ai-voice-receptionist.kishor.tech/api/hospital/webhook/doctor-tools`
- **Transcriber:** Soniox v6 (`stt-rt-v5`), Automatic language detection, Intelligent Turn-Taking ON, Background Denoising ON.

## 11-Specialist Roster (Full-Mesh Warm Transfer)
1. **Dr. Front Desk - Nora** — Lead Medical Receptionist & Patient Intake
2. **Triage Nurse - Maya** — Clinical Triage & Emergency Routing (`911` escalation on red-flag symptoms)
3. **Cardiology Desk - Dr. Carter** — Cardiology & Vascular Scheduling
4. **Dermatology Desk - Dr. Elena** — Dermatology & Skin Clinic
5. **Pediatrics Desk - Dr. Lucas** — Pediatrics & Child Wellness
6. **Orthopedics Desk - Dr. Mason** — Orthopedics, X-Ray & Sports Medicine
7. **Telehealth Coordinator - Zara** — Virtual Video Visit Setup
8. **Pharmacy & Refills - Sam** — Prescription Refill Requests
9. **Insurance & Billing - Priya** — Insurance Verification & Copays
10. **Lab & Diagnostics - Liam** — Bloodwork, Imaging & Fasting Prep
11. **Patient Care & Follow-Up - Chloe** — Post-Visit Follow-Ups & Feedback

## Dedicated Tool Calls (`doctor_*`)
- `doctor_check_availability` — Real-time department/doctor slot lookup
- `doctor_book_appointment` — Real-time Neon DB + Google Calendar + WhatsApp + Telnyx SMS + Email booking
- `doctor_lookup_appointment` — Lookup by patient phone or name
- `doctor_reschedule_appointment` — Reschedule & sync calendar
- `doctor_cancel_appointment` — Cancel & release slot
- `doctor_triage_assess` — Symptom severity & department routing
- `doctor_prescription_refill` — Log refill request for physician approval
- `doctor_insurance_verify` — Check plan acceptance & copay
- `doctor_transfer_specialist` — Log warm-handoff context before Squad transfer

## Safety Rules
- Never diagnose or prescribe medication.
- For chest pain, stroke symptoms, severe bleeding, or difficulty breathing, instruct the caller to hang up and call **911** immediately.
