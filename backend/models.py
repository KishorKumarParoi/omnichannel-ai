import json
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional, Dict, Any, Union
from enum import Enum
from datetime import datetime

import json
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional, Dict, Any, Union
from enum import Enum
from datetime import datetime

# ==============================================================================
# 🏥 Hospital & Doctor-Focused Clinical Domain Models
# Renowned Hospital Doctor Appointment Booking & Patient Medical History Tracking
# ==============================================================================

class HospitalDepartment(str, Enum):
    CARDIOLOGY = "Cardiology"
    NEUROLOGY = "Neurology"
    ONCOLOGY = "Oncology"
    ORTHOPEDICS = "Orthopedics"
    PEDIATRICS = "Pediatrics"
    INTERNAL_MEDICINE = "Internal Medicine"
    DERMATOLOGY = "Dermatology"
    GENERAL_SURGERY = "General Surgery"

class AppointmentType(str, Enum):
    INITIAL_CONSULTATION = "Initial Consultation"
    FOLLOW_UP_REVIEW = "Follow-up Review"
    SECOND_OPINION = "Second Opinion"
    POST_OP_CHECKUP = "Post-Operative Checkup"
    URGENT_TRIAGE = "Urgent Triage"

class TriagePriority(str, Enum):
    ROUTINE = "ROUTINE"
    PRIORITY = "PRIORITY"
    EMERGENCY = "EMERGENCY"

class DoctorProfile(BaseModel):
    id: str
    tenant_id: str = "hospital"
    name: str
    title: str = "MD"
    department: str
    specialty: str
    qualification: str = ""
    experience_years: int = 15
    chamber_no: str
    consultation_fee: float = 200.0
    available_days: str = "Mon,Tue,Wed,Thu,Fri"
    slot_duration_mins: int = 30
    rating: float = 4.9
    active: int = 1

class MedicalHistoryEntry(BaseModel):
    id: Optional[str] = None
    patient_id: str
    mrn: str
    tenant_id: str = "hospital"
    visit_date: str
    doctor_name: str
    department: str
    chief_complaint: str
    diagnosis: str
    vitals: Dict[str, Any] = Field(default_factory=dict)
    prescriptions: List[str] = Field(default_factory=list)
    lab_reports_summary: Optional[str] = ""
    clinical_notes: Optional[str] = ""
    followup_recommended: Optional[str] = ""
    created_at: Optional[str] = None

class PatientProfile(BaseModel):
    id: str
    mrn: str
    tenant_id: str = "hospital"
    full_name: str
    phone: str
    email: Optional[str] = ""
    date_of_birth: Optional[str] = ""
    gender: Optional[str] = "Not Specified"
    blood_group: Optional[str] = "Unknown"
    allergies: List[str] = Field(default_factory=list)
    chronic_conditions: List[str] = Field(default_factory=list)
    active_medications: List[str] = Field(default_factory=list)
    emergency_contact_name: Optional[str] = ""
    emergency_contact_phone: Optional[str] = ""
    created_at: Optional[str] = None
    updated_at: Optional[str] = None
    medical_history: List[MedicalHistoryEntry] = Field(default_factory=list)

class DoctorAppointmentCreate(BaseModel):
    patient_name: str
    patient_phone: str
    patient_email: Optional[str] = ""
    doctor_name: str
    department: Optional[str] = ""
    appointment_datetime: str
    appointment_type: Optional[str] = "Initial Consultation"
    symptoms: Optional[str] = ""
    is_followup: Optional[bool] = False
    mrn: Optional[str] = ""
    tenant_id: Optional[str] = "hospital"

class DoctorAppointmentRecord(BaseModel):
    id: str
    token_no: int
    mrn: str
    patient_name: str
    patient_phone: str
    patient_email: Optional[str] = ""
    doctor_name: str
    department: str
    chamber_no: str
    appointment_datetime: str
    appointment_type: str
    status: str = "CONFIRMED"
    triage_priority: str = "ROUTINE"
    symptoms: Optional[str] = ""
    created_at: str

class TriageAssessmentRequest(BaseModel):
    patient_name: Optional[str] = "Patient"
    phone: Optional[str] = ""
    symptoms: str
    duration_days: Optional[int] = 1
    severity_scale_1_to_10: Optional[int] = 5

class TriageAssessmentResponse(BaseModel):
    priority: str
    is_emergency: bool
    recommended_department: str
    recommended_doctor: str
    clinical_advisory: str
    escalation_instructions: str

# Legacy Backwards-Compatible Models
class ServiceType(str, Enum):
    WOMENS_HAIRCUT = "Womens Haircut"
    MENS_CUT = "Mens Cut"
    BALAYAGE = "Balayage"
    FULL_HIGHLIGHTS = "Full Highlights"
    KERATIN = "Keratin Treatment"
    MANI_PEDI = "Mani Pedi"

class StylistName(str, Enum):
    ELENA = "Elena"
    MARCUS = "Marcus"
    CHLOE = "Chloe"
    ANY = "any"

# Vapi Inbound Tool Call Models
class ToolFunctionCall(BaseModel):
    name: str
    arguments: Union[Dict[str, Any], str] = Field(default_factory=dict)

    @field_validator("arguments", mode="before")
    @classmethod
    def parse_arguments(cls, v):
        if isinstance(v, str):
            try:
                return json.loads(v)
            except Exception:
                return {}
        return v or {}

class ToolCallItem(BaseModel):
    id: str
    type: str = "function"
    function: ToolFunctionCall

class VapiMessage(BaseModel):
    model_config = {"extra": "allow"}
    type: Optional[str] = None
    toolCalls: Optional[List[ToolCallItem]] = None
    call: Optional[Dict[str, Any]] = None
    transcript: Optional[str] = None
    summary: Optional[str] = None
    recordingUrl: Optional[str] = None
    analysis: Optional[Dict[str, Any]] = None
    artifact: Optional[Dict[str, Any]] = None
    structuredData: Optional[Dict[str, Any]] = None
    successEvaluation: Optional[Union[str, bool]] = None
    durationSeconds: Optional[Union[int, float]] = None

class VapiWebhookPayload(BaseModel):
    model_config = {"extra": "allow"}
    message: VapiMessage

# Outbound Vapi Tool Response
class ToolResult(BaseModel):
    toolCallId: str
    result: str

class VapiToolResponse(BaseModel):
    results: List[ToolResult]

# Salon / Clinic Domain Models
class AppointmentCreate(BaseModel):
    caller_name: str
    caller_phone: str
    service_name: str
    stylist_name: Optional[str] = "Elena"
    appointment_datetime: str
    special_notes: Optional[str] = ""

class AppointmentRecord(BaseModel):
    id: str
    caller_name: str
    caller_phone: str
    service_name: str
    stylist_name: str
    start_time: str
    end_time: str
    status: str = "CONFIRMED"
    created_at: str

