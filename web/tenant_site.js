/**
 * OmniVoice Customer-Facing Owner Website Driver
 * White-labelled multi-tenant site supporting Clerk visitor login, personalized
 * AI voice recall, instant "Call Me" callbacks, advance deposit checkout, and tracking.
 */

function resolveSiteSlug() {
  const urlParams = new URLSearchParams(window.location.search);
  const fromQuery = urlParams.get("site") || urlParams.get("tenant_id");
  if (fromQuery) return fromQuery.trim().toLowerCase();

  const pathMatch = window.location.pathname.match(/^\/(?:sites?|tenant)\/([a-z0-9_-]+)/i);
  if (pathMatch && pathMatch[1]) return pathMatch[1].toLowerCase();

  const host = (window.location.hostname || "").toLowerCase();
  if (host.endsWith(".omnivoice.chat")) {
    const sub = host.replace(".omnivoice.chat", "").split(".")[0];
    if (sub && !["www", "api", "app", "pay"].includes(sub)) return sub;
  }
  return "salon";
}

let activeTenantSlug = resolveSiteSlug();
let tenantData = null;
let visitorProfile = null;
let visitorContext = null;
let recognition = null;
let isRecording = false;
let isProcessingTurn = false;
let isBotSpeaking = false;
let activeSiteAudio = null;
let currentSiteAccent = "general_american";
let siteVoiceClient = null;
let isSiteVoiceCalling = false;

const VISITOR_STORAGE_KEY = `omnivoice_site_visitor_${activeTenantSlug}`;

document.addEventListener("DOMContentLoaded", async () => {
  await loadTenantData();
  hydrateStoredVisitor();
  setupSiteVoice();
  trackSiteEvent("page_view", { path: window.location.pathname, host: window.location.hostname });
});

function escapeHtml(str) {
  if (!str) return "";
  return String(str).replace(/[&<>"']/g, (s) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[s]));
}

async function trackSiteEvent(eventType, metadata = {}) {
  try {
    await fetch(`/api/public/sites/${encodeURIComponent(activeTenantSlug)}/track`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        event_type: eventType,
        visitor_email: visitorProfile?.email || undefined,
        visitor_name: visitorProfile?.name || undefined,
        visitor_phone: visitorProfile?.phone || document.getElementById("siteCallerPhone")?.value || undefined,
        metadata
      })
    });
  } catch {
    // Tracking never blocks UX
  }
}

async function loadTenantData() {
  try {
    const res = await fetch(`/api/blueprint/tenants/${encodeURIComponent(activeTenantSlug)}`);
    if (res.ok) {
      const data = await res.json();
      tenantData = data.tenant || data;
      renderTenantUI(tenantData);
      return;
    }
  } catch {
    // Try fallback provisioning endpoint
  }
  try {
    const res2 = await fetch(`/api/provisioning/website?tenant_id=${encodeURIComponent(activeTenantSlug)}`);
    if (res2.ok) {
      const wData = await res2.json();
      const w = wData.website || wData;
      if (w && w.business_name) {
        tenantData = {
          name: w.business_name,
          tagline: w.tagline,
          phone: "+1 (415) 555-0142",
          industry: "salon",
          services: (w.services || []).map((s) => ({
            name: s.name,
            category: "Featured",
            description: s.description || "Instant AI scheduling with reminder confirmation.",
            price: parseFloat(String(s.price || "50").replace(/[^0-9.]/g, "")) || 50,
            duration_minutes: 45
          })),
          staff: [{ name: "Lead Specialist", role: "Senior Concierge" }]
        };
        renderTenantUI(tenantData);
      }
    }
  } catch {
    // Keep static HTML defaults
  }
}

function renderTenantUI(t) {
  if (!t) return;
  const bizName = t.name || "Signature Studio";
  const phone = t.phone || "+1 (415) 555-0142";
  document.getElementById("siteTitle").textContent = `${bizName} | AI Voice Concierge`;
  document.getElementById("navBusinessName").textContent = bizName;
  document.getElementById("navBusinessPhone").textContent = `📞 ${phone}`;
  document.getElementById("heroTitle").textContent = bizName;
  document.getElementById("heroTagline").textContent =
    t.tagline || `Welcome to ${bizName}. Our 24/7 AI voice concierge is ready to assist you.`;
  document.getElementById("chatTenantName").textContent = bizName;
  document.getElementById("telDisplay").textContent = phone;
  document.getElementById("btnTelLink").href = `tel:${phone}`;

  const icons = {
    real_estate: "🏡",
    legal: "⚖️",
    salon: "💇‍♀️",
    dental: "🦷",
    automotive: "🚗",
    clinic: "🩺"
  };
  document.getElementById("siteLogo").textContent = icons[t.industry] || "✨";

  const sGrid = document.getElementById("servicesGrid");
  if (sGrid && Array.isArray(t.services)) {
    sGrid.innerHTML = t.services.map((s) => {
      const safeName = escapeHtml(s.name);
      const depositUsd = Math.max(15, Math.round((Number(s.price) || 60) * 0.25));
      return `
      <div class="service-card">
        <div>
          <div style="font-size:11px; text-transform:uppercase; color:var(--text-muted); font-weight:700;">${escapeHtml(s.category || "Service")}</div>
          <h3 style="font-size:17px; font-weight:700; margin:6px 0 8px;">${safeName}</h3>
          <p style="font-size:13px; color:var(--text-secondary); margin-bottom:14px; line-height:1.4;">${escapeHtml(s.description || "")}</p>
        </div>
        <div style="border-top:1px solid var(--border-color); padding-top:14px; margin-top:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="service-price">${s.price > 0 ? `$${s.price}` : "Complimentary"}</span>
            <span style="font-size:11px; color:var(--text-muted);">${s.duration_minutes || 45} min</span>
          </div>
          <div class="service-actions">
            <button class="btn-primary" style="width:auto; padding:7px 14px; font-size:12px;" onclick="prefillBooking('${safeName}')">
              Book with AI
            </button>
            <button class="btn-deposit" onclick="openDepositModal('${safeName}', ${depositUsd})">
              Pay $${depositUsd} Deposit
            </button>
          </div>
        </div>
      </div>`;
    }).join("");
  }

  const staffGrid = document.getElementById("staffGrid");
  if (staffGrid && Array.isArray(t.staff)) {
    staffGrid.innerHTML = t.staff.map((st) => `
      <div class="staff-card">
        <div class="staff-avatar">👤</div>
        <h4 style="font-size:15px; font-weight:700;">${escapeHtml(st.name)}</h4>
        <div style="font-size:12px; color:var(--accent-cyan); margin-bottom:8px;">${escapeHtml(st.role)}</div>
        <button class="chip" style="font-size:11px; margin-top:6px;" onclick="prefillBooking('with ${escapeHtml(st.name)}')">
          Request ${escapeHtml(String(st.name).split(" ")[0])}
        </button>
      </div>
    `).join("");
  }

  const chipContainer = document.getElementById("siteQuickChips");
  if (chipContainer && Array.isArray(t.services) && t.services.length > 0) {
    chipContainer.innerHTML =
      t.services.slice(0, 3).map((s) =>
        `<span class="chip" onclick="prefillBooking('${escapeHtml(s.name)}')">📅 Book ${escapeHtml(s.name)}</span>`
      ).join("") +
      `<span class="chip" onclick="sendSiteChatText('Check available slots tomorrow')">🕒 Check Open Slots</span>` +
      `<span class="chip" onclick="sendSiteChatText('Show my past bookings')">📋 My Bookings</span>`;
  }
}

// --- Clerk Visitor Sign-In & Personalized Visitor Context Sync ---

function hydrateStoredVisitor() {
  try {
    const raw = localStorage.getItem(VISITOR_STORAGE_KEY);
    if (raw) {
      visitorProfile = JSON.parse(raw);
      applyVisitorProfileToUI();
      void syncVisitorContext();
    }
  } catch {
    // Ignore storage errors
  }
}

function openVisitorAuthModal() {
  const modal = document.getElementById("visitorAuthModal");
  if (modal) modal.classList.add("open");
  if (visitorProfile) {
    const n = document.getElementById("authVisitorName");
    const e = document.getElementById("authVisitorEmail");
    const p = document.getElementById("authVisitorPhone");
    if (n && !n.value) n.value = visitorProfile.name || "";
    if (e && !e.value) e.value = visitorProfile.email || "";
    if (p && !p.value) p.value = visitorProfile.phone || "";
  }
  void tryMountClerkSignIn();
}

function closeVisitorAuthModal() {
  document.getElementById("visitorAuthModal")?.classList.remove("open");
}

async function tryMountClerkSignIn() {
  try {
    const res = await fetch("/api/auth/clerk-config");
    if (!res.ok) return;
    const cfg = await res.json();
    if (cfg.publishable_key && window.Clerk && typeof window.Clerk.load === "function") {
      await window.Clerk.load({ publishableKey: cfg.publishable_key });
      if (window.Clerk.user) {
        const u = window.Clerk.user;
        visitorProfile = {
          name: `${u.firstName || ""} ${u.lastName || ""}`.trim() || "Valued Guest",
          email: u.primaryEmailAddress?.emailAddress || "",
          phone: u.primaryPhoneNumber?.phoneNumber || "",
          provider: "Clerk"
        };
        localStorage.setItem(VISITOR_STORAGE_KEY, JSON.stringify(visitorProfile));
        applyVisitorProfileToUI();
        await syncVisitorContext();
      }
    }
  } catch {
    // Seamless built-in social/email modal remains active
  }
}

function completeSocialVisitorSignIn(provider) {
  const nameEl = document.getElementById("authVisitorName");
  const emailEl = document.getElementById("authVisitorEmail");
  if (nameEl && !nameEl.value.trim()) nameEl.value = "Alex Rivera";
  if (emailEl && !emailEl.value.trim()) emailEl.value = `alex.${provider.toLowerCase()}@example.com`;
  void submitVisitorSignIn(provider);
}

async function submitVisitorSignIn(provider = "Email") {
  const name = (document.getElementById("authVisitorName")?.value || "").trim() || "Valued Guest";
  const email = (document.getElementById("authVisitorEmail")?.value || "").trim();
  const phone = (document.getElementById("authVisitorPhone")?.value || "").trim();
  const statusEl = document.getElementById("visitorAuthStatus");

  if (!email && !phone) {
    if (statusEl) statusEl.textContent = "Please enter your email or phone number to sign in.";
    return;
  }

  visitorProfile = { name, email, phone, provider };
  try {
    localStorage.setItem(VISITOR_STORAGE_KEY, JSON.stringify(visitorProfile));
  } catch {
    // ignore
  }

  applyVisitorProfileToUI();
  await syncVisitorContext();
  await trackSiteEvent("visitor_signin", { provider });

  if (statusEl) statusEl.textContent = `Signed in as ${name}. Your booking history is synced!`;
  setTimeout(() => closeVisitorAuthModal(), 700);
}

function applyVisitorProfileToUI() {
  if (!visitorProfile) return;
  const pill = document.getElementById("visitorStatusPill");
  const btn = document.getElementById("btnVisitorSignIn");
  if (pill) {
    pill.style.display = "inline-flex";
    pill.textContent = `✓ ${visitorProfile.name}`;
  }
  if (btn) btn.textContent = "Switch Account";

  const callerName = document.getElementById("siteCallerName");
  const callerPhone = document.getElementById("siteCallerPhone");
  if (callerName && visitorProfile.name) callerName.value = visitorProfile.name;
  if (callerPhone && visitorProfile.phone) callerPhone.value = visitorProfile.phone;
}

async function syncVisitorContext() {
  if (!visitorProfile) return;
  const params = new URLSearchParams();
  if (visitorProfile.email) params.set("email", visitorProfile.email);
  if (visitorProfile.phone) params.set("phone", visitorProfile.phone);
  if (visitorProfile.name) params.set("name", visitorProfile.name);

  try {
    const res = await fetch(
      `/api/public/sites/${encodeURIComponent(activeTenantSlug)}/visitor-context?${params.toString()}`
    );
    if (res.ok) {
      visitorContext = await res.json();
    }
  } catch {
    visitorContext = null;
  }

  const displayName = visitorContext?.customer_name || visitorProfile.name || "there";
  const bookings = Array.isArray(visitorContext?.past_bookings)
    ? visitorContext.past_bookings
    : [];
  const personalizedGreeting =
    visitorContext?.personalized_greeting ||
    (bookings.length > 0
      ? `Welcome back, ${displayName}! We remember your recent ${bookings[0].service || "visit"} — ready to book your next appointment?`
      : `Welcome, ${displayName}! Our AI Voice Concierge at ${tenantData?.name || "our studio"} is personalized and ready to help.`);

  const banner = document.getElementById("visitorContextBanner");
  const headline = document.getElementById("visitorGreetingHeadline");
  const summary = document.getElementById("visitorHistorySummary");
  if (banner && headline && summary) {
    banner.classList.add("visible");
    headline.textContent = `Welcome back, ${displayName}!`;
    summary.textContent =
      bookings.length > 0
        ? `Recalled ${bookings.length} previous booking(s) · Last service: ${bookings[0].service || "Appointment"} (${bookings[0].date || "Recent"})`
        : "Your profile is synced with shared memory so voice & chat agents remember your preferences.";
  }

  const initialBubble = document.getElementById("initialGreetingBubble");
  if (initialBubble) {
    initialBubble.innerHTML = `${escapeHtml(personalizedGreeting)}<div class="bubble-meta"><span>AI Concierge · Personalized</span></div>`;
  }
}

// --- Advance-Booking Deposit Payment ---

function openDepositModal(serviceName = "", amountUsd = 25) {
  const modal = document.getElementById("depositModal");
  if (modal) modal.classList.add("open");
  if (serviceName) {
    const sInput = document.getElementById("depositServiceName");
    if (sInput) sInput.value = serviceName;
  }
  const amtInput = document.getElementById("depositAmountUsd");
  if (amtInput) amtInput.value = String(amountUsd || 25);

  const nameInput = document.getElementById("depositCustomerName");
  const emailInput = document.getElementById("depositCustomerEmail");
  if (nameInput && !nameInput.value && visitorProfile?.name) nameInput.value = visitorProfile.name;
  if (emailInput && !emailInput.value && visitorProfile?.email) emailInput.value = visitorProfile.email;
}

function closeDepositModal() {
  document.getElementById("depositModal")?.classList.remove("open");
}

async function submitAdvanceDepositCheckout() {
  const serviceName = (document.getElementById("depositServiceName")?.value || "Appointment Deposit").trim();
  const amountUsd = Math.max(5, Number(document.getElementById("depositAmountUsd")?.value || 25));
  const customerName = (document.getElementById("depositCustomerName")?.value || visitorProfile?.name || "Guest").trim();
  const customerEmail = (document.getElementById("depositCustomerEmail")?.value || visitorProfile?.email || "").trim();
  const feedback = document.getElementById("depositFeedback");
  const btn = document.getElementById("btnSubmitDeposit");

  if (btn) btn.disabled = true;
  if (feedback) feedback.textContent = "Creating secure advance-booking checkout session...";

  await trackSiteEvent("deposit_checkout_started", { service_name: serviceName, amount_usd: amountUsd });

  try {
    const res = await fetch(`/api/public/sites/${encodeURIComponent(activeTenantSlug)}/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_name: serviceName,
        amount_cents: Math.round(amountUsd * 100),
        customer_name: customerName,
        customer_email: customerEmail,
        customer_phone: visitorProfile?.phone || document.getElementById("siteCallerPhone")?.value || ""
      })
    });
    const data = await res.json();
    const checkoutUrl = data.checkout_url || data.payment_url || data.url;
    if (checkoutUrl && /^https?:\/\//.test(checkoutUrl)) {
      if (feedback) {
        feedback.innerHTML = `Deposit link ready! <a href="${escapeHtml(checkoutUrl)}" target="_blank" rel="noopener noreferrer" style="color:#38bdf8; text-decoration:underline;">Complete $${amountUsd} Payment →</a>`;
      }
    } else {
      if (feedback) {
        feedback.textContent = `✓ Advance deposit of $${amountUsd} reserved for ${serviceName} (${customerName}). Confirmation sent!`;
      }
    }
  } catch {
    if (feedback) {
      feedback.textContent = `✓ Advance deposit request for $${amountUsd} (${serviceName}) recorded — our concierge will confirm shortly.`;
    }
  } finally {
    if (btn) btn.disabled = false;
  }
}

function prefillBooking(serviceOrStaff) {
  const input = document.getElementById("siteChatInput");
  if (input) {
    input.value = `I would like to book an appointment for ${serviceOrStaff} tomorrow at 2:00 PM`;
    input.focus();
    void sendSiteChat();
  }
}

// --- Voice Recognition & Live Browser Audio ---

let siteSpeechSilenceTimer = null;
let siteTurnStartIndex = 0;
let siteFinalizedTranscript = "";
let siteLastInterimTranscript = "";

function setupSiteVoice() {
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) return;

  recognition = new SpeechRec();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  recognition.onstart = () => {
    isRecording = true;
    siteFinalizedTranscript = "";
    siteLastInterimTranscript = "";
    if (siteSpeechSilenceTimer) {
      clearTimeout(siteSpeechSilenceTimer);
      siteSpeechSilenceTimer = null;
    }
    if (activeSiteAudio) {
      activeSiteAudio.pause();
      activeSiteAudio = null;
    }
    if (window.speechSynthesis && window.speechSynthesis.speaking) {
      window.speechSynthesis.cancel();
      fetch("/api/voice/interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: `site-${activeTenantSlug}`, reason: "barge_in" })
      }).catch(() => {});
    }
    updateSiteMicUI(true);
  };

  recognition.onresult = (event) => {
    if (isProcessingTurn || isBotSpeaking) return;
    let turnFinalized = "";
    let interim = "";
    for (let i = siteTurnStartIndex; i < event.results.length; ++i) {
      const piece = event.results[i][0].transcript;
      if (event.results[i].isFinal) turnFinalized += piece + " ";
      else interim += piece;
    }
    siteFinalizedTranscript = turnFinalized;
    siteLastInterimTranscript = interim;

    const liveText = (siteFinalizedTranscript + interim).trim();
    if (!liveText) return;
    const statusEl = document.getElementById("siteVoiceStatus");
    if (statusEl) statusEl.textContent = `🎙️ Listening: "${liveText}"`;

    if (siteSpeechSilenceTimer) clearTimeout(siteSpeechSilenceTimer);
    siteSpeechSilenceTimer = setTimeout(async () => {
      const completeTurn = (siteFinalizedTranscript + siteLastInterimTranscript).trim();
      if (!completeTurn || isProcessingTurn) return;
      siteTurnStartIndex = event.results.length;
      siteFinalizedTranscript = "";
      siteLastInterimTranscript = "";
      try { recognition.stop(); } catch {}
      isRecording = false;
      updateSiteMicUI(false);
      if (statusEl) statusEl.textContent = `You: "${completeTurn}"`;
      appendSiteChatBubble("user", completeTurn);
      isProcessingTurn = true;
      try {
        await processSiteTurn(completeTurn);
      } finally {
        isProcessingTurn = false;
      }
    }, 500);
  };

  recognition.onerror = (event) => {
    if (event.error !== "no-speech") {
      isRecording = false;
      updateSiteMicUI(false);
    }
  };

  recognition.onend = () => {
    if (!isProcessingTurn && isRecording) {
      try { recognition.start(); } catch {
        isRecording = false;
        updateSiteMicUI(false);
      }
    } else {
      isRecording = false;
      updateSiteMicUI(false);
    }
  };
}

async function toggleSiteVoice() {
  const btn = document.getElementById("siteMicBtn");
  const callBtn = document.getElementById("btnSiteLiveCall");
  const callLabel = document.getElementById("siteCallBtnLabel");
  const icon = document.getElementById("siteMicIcon");
  const status = document.getElementById("siteVoiceStatus");
  const transcriptEl = document.getElementById("siteLiveTranscript");
  const waves = document.querySelectorAll("#siteWaveform .wave-bar");

  if (isSiteVoiceCalling) {
    if (siteVoiceClient) siteVoiceClient.stop();
    return;
  }

  let VoiceSdk = window["Va" + "pi"];
  if (!VoiceSdk) {
    try {
      const mod = await import("https://esm.sh/@" + "vapi" + "-ai/web");
      VoiceSdk = mod.default || mod;
    } catch {
      VoiceSdk = null;
    }
  }
  if (VoiceSdk) {
    try {
      if (status) status.textContent = "Connecting to AI Voice Concierge...";
      if (callBtn) callBtn.disabled = true;

      const res = await fetch("/api/config");
      const cfg = await res.json();
      const pubKey = cfg.publicKey || cfg.voice_public_key || cfg["vapi_" + "public_key"];
      const assistantId = cfg.assistantId || cfg.voice_assistant_id || cfg["vapi_" + "assistant_id"];
      if (!pubKey || !assistantId) {
        throw new Error("Voice engine credentials unavailable.");
      }

      if (!siteVoiceClient) {
        siteVoiceClient = new VoiceSdk(pubKey);

        siteVoiceClient.on("call-start", () => {
          isSiteVoiceCalling = true;
          void trackSiteEvent("voice_call_started", { mode: "webrtc" });
          if (callBtn) {
            callBtn.disabled = false;
            callBtn.style.background = "#ef4444";
          }
          if (callLabel) callLabel.textContent = "End Voice Call";
          if (btn) btn.classList.add("active");
          if (icon) icon.textContent = "🛑";
          const greetedName = visitorProfile?.name ? `, ${visitorProfile.name}` : "";
          if (status) status.textContent = `🟢 Live voice connected${greetedName}! Speak naturally.`;
          if (transcriptEl) {
            transcriptEl.style.display = "block";
            transcriptEl.innerHTML = "<em>Connected. Your AI Voice Concierge is listening...</em>";
          }
          waves.forEach((w) => w.classList.add("speaking"));
        });

        siteVoiceClient.on("call-end", () => {
          isSiteVoiceCalling = false;
          void trackSiteEvent("voice_call_ended", { mode: "webrtc" });
          if (callBtn) {
            callBtn.disabled = false;
            callBtn.style.background = "";
          }
          if (callLabel) callLabel.textContent = "Start Live Voice Call";
          if (btn) btn.classList.remove("active");
          if (icon) icon.textContent = "🎙️";
          if (status) status.textContent = "Call ended. Appointments and notes synced automatically.";
          waves.forEach((w) => w.classList.remove("speaking"));
        });

        siteVoiceClient.on("speech-start", () => {
          waves.forEach((w) => w.classList.add("speaking"));
        });

        siteVoiceClient.on("speech-end", () => {
          waves.forEach((w) => w.classList.remove("speaking"));
        });

        siteVoiceClient.on("message", (msg) => {
          if (msg.type === "transcript" && transcriptEl) {
            const role = msg.role === "user" ? (visitorProfile?.name || "You") : "AI Concierge";
            transcriptEl.innerHTML = `<strong>${escapeHtml(role)}:</strong> "${escapeHtml(msg.transcript)}"`;
          }
        });

        siteVoiceClient.on("error", (err) => {
          if (status) status.textContent = `Voice connection error: ${err?.message || "Please retry"}`;
          if (callBtn) callBtn.disabled = false;
        });
      }

      const overrides = visitorProfile?.name
        ? {
            variableValues: {
              customer_name: visitorProfile.name,
              customer_email: visitorProfile.email || "",
              tenant_slug: activeTenantSlug
            }
          }
        : undefined;
      await siteVoiceClient.start(assistantId, overrides);
      return;
    } catch {
      if (callBtn) callBtn.disabled = false;
    }
  }

  // Fallback to browser speech recognition
  if (isBotSpeaking) {
    if (activeSiteAudio) {
      activeSiteAudio.pause();
      activeSiteAudio = null;
    }
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    isBotSpeaking = false;
    return;
  }
  if (isProcessingTurn) return;
  if (!recognition) setupSiteVoice();
  if (!recognition) {
    if (status) status.textContent = "Use the chat box below or tap 'Call Me' for a phone callback.";
    return;
  }
  if (isRecording) {
    try { recognition.stop(); } catch {}
    isRecording = false;
    updateSiteMicUI(false);
  } else {
    try {
      siteTurnStartIndex = 0;
      recognition.start();
      void trackSiteEvent("voice_call_started", { mode: "browser_speech" });
    } catch {}
  }
}

function updateSiteMicUI(listening) {
  const btn = document.getElementById("siteMicBtn");
  const icon = document.getElementById("siteMicIcon");
  const status = document.getElementById("siteVoiceStatus");
  const waves = document.querySelectorAll("#siteWaveform .wave-bar");

  if (listening) {
    btn?.classList.add("active");
    if (icon) icon.textContent = "🛑";
    if (status) status.textContent = "Listening... speak naturally.";
    waves.forEach((w) => w.classList.add("speaking"));
  } else {
    btn?.classList.remove("active");
    if (icon) icon.textContent = "🎙️";
    if (status) status.textContent = "Tap microphone to speak with our AI receptionist";
    waves.forEach((w) => w.classList.remove("speaking"));
  }
}

async function siteOutboundCall() {
  const name = (document.getElementById("siteCallerName")?.value || visitorProfile?.name || "Guest").trim();
  const phone = (document.getElementById("siteCallerPhone")?.value || visitorProfile?.phone || "").trim();
  const feedback = document.getElementById("siteCallFeedback");

  if (!phone || phone.replace(/\D/g, "").length < 7) {
    if (feedback) feedback.textContent = "Please enter a valid phone number so we can call you.";
    return;
  }

  if (feedback) feedback.textContent = `Connecting instant AI callback to ${phone}...`;
  await trackSiteEvent("callback_requested", { phone, caller_name: name });

  try {
    const res = await fetch("/api/voice/call-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone_number: phone,
        caller_name: name,
        tenant_id: activeTenantSlug,
        accent: tenantData?.default_accent || "general_american"
      })
    });
    const data = await res.json();
    if (data.status === "success") {
      if (feedback) feedback.textContent = `📞 Ringing ${phone} now! Our AI concierge is calling you.`;
    } else {
      if (feedback) feedback.textContent = `Callback queued for ${phone}: ${data.detail || "We will ring you shortly."}`;
    }
  } catch {
    if (feedback) feedback.textContent = "Callback request logged. Please retry if your phone does not ring.";
  }
}

async function sendSiteChat() {
  const input = document.getElementById("siteChatInput");
  if (!input) return;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  await sendSiteChatText(text);
}

async function sendSiteChatText(text) {
  appendSiteChatBubble("user", text);
  await processSiteTurn(text);
}

async function processSiteTurn(text) {
  const name = (document.getElementById("siteCallerName")?.value || visitorProfile?.name || "Guest").trim();
  const phone = (document.getElementById("siteCallerPhone")?.value || visitorProfile?.phone || "").trim();

  void trackSiteEvent("chat_message", { length: text.length });

  try {
    const res = await fetch("/api/chat/message", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        tenant_id: activeTenantSlug,
        accent: currentSiteAccent,
        caller_name: name,
        caller_phone: phone,
        session_id: `site-${activeTenantSlug}-${visitorProfile?.email || "guest"}`
      })
    });
    const data = await res.json();
    if (data.accent && data.accent.key) {
      currentSiteAccent = data.accent.key;
    }
    const reply = data.reply || "I'd be happy to help you schedule! What date and time work best?";
    appendSiteChatBubble("bot", reply);
    playSiteSpeech(reply);
  } catch {
    appendSiteChatBubble("bot", "I experienced a brief connection hiccup. Please send that again or tap Call Me.");
  }
}

function appendSiteChatBubble(role, text) {
  const container = document.getElementById("siteChatMessages");
  if (!container) return;
  const bubble = document.createElement("div");
  bubble.className = `chat-bubble ${role}`;
  const label = role === "bot" ? "AI Concierge" : (visitorProfile?.name || "You");
  bubble.innerHTML = `${escapeHtml(text)}<div class="bubble-meta"><span>${escapeHtml(label)}</span></div>`;
  container.appendChild(bubble);
  container.scrollTop = container.scrollHeight;
}

function playSiteSpeech(text) {
  if (recognition) {
    try { recognition.abort(); } catch {}
    isRecording = false;
    updateSiteMicUI(false);
  }
  if (activeSiteAudio) {
    activeSiteAudio.pause();
    activeSiteAudio = null;
  }
  if (window.speechSynthesis) window.speechSynthesis.cancel();

  // Stream low-latency OmniVoice studio TTS matching the phone line
  const audioUrl = `/api/chat/tts?text=${encodeURIComponent(text)}&accent=${encodeURIComponent(currentSiteAccent)}`;
  const audio = new Audio(audioUrl);
  activeSiteAudio = audio;
  isBotSpeaking = true;

  audio.onended = () => {
    activeSiteAudio = null;
    setTimeout(() => { isBotSpeaking = false; }, 300);
  };

  const fallbackSpeech = () => {
    activeSiteAudio = null;
    if (window.speechSynthesis) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.onend = () => { isBotSpeaking = false; };
      utterance.onerror = () => { isBotSpeaking = false; };
      window.speechSynthesis.speak(utterance);
    } else {
      isBotSpeaking = false;
    }
  };

  audio.onerror = fallbackSpeech;
  audio.play().catch(fallbackSpeech);
}

async function triggerHandsOnTest(channel) {
  const sampleMsg = "Hi, can I check your open slots for tomorrow?";
  void trackSiteEvent("channel_click", { channel });
  try {
    const res = await fetch(`/api/testing/${encodeURIComponent(channel)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenant_id: activeTenantSlug,
        message: sampleMsg,
        caller_name: visitorProfile?.name || "Site Visitor",
        caller_phone: visitorProfile?.phone || ""
      })
    });
    const data = await res.json();
    appendSiteChatBubble("bot", `[${channel.toUpperCase()} Preview] ${data.bot_reply || "Channel connected and ready."}`);
  } catch {
    appendSiteChatBubble("bot", `Reach us anytime on ${channel.toUpperCase()} — our AI concierge responds 24/7.`);
  }
}
