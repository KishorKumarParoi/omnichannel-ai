(() => {
  const TENANT_ID = "salon";
  let allAppointments = [];
  let vapiClient = null;
  let vapiConfig = null;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function apiJson(url, options = {}) {
    const res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
    const text = await res.text();
    let data = {};
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    if (!res.ok) {
      throw new Error(data.detail || data.message || `HTTP ${res.status}`);
    }
    return data;
  }

  // Tab switching
  function switchTab(tabName) {
    document.querySelectorAll(".nav-tab").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.tab === tabName);
    });
    document.querySelectorAll(".tab-panel").forEach((panel) => {
      panel.classList.toggle("active", panel.id === `tab-${tabName}`);
    });
  }

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  // Set default booking datetime to tomorrow at 11:00 AM
  function setDefaultBookingTime() {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(11, 0, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    $("bookDatetime").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  // Integration Health
  function setDot(id, state) {
    const el = $(id);
    if (!el) return;
    el.className = "dot " + (state === "ok" ? "ok" : state === "warn" ? "warn" : "err");
  }

  async function loadIntegrationsHealth() {
    try {
      const [health, integrations] = await Promise.all([
        apiJson("/health"),
        apiJson("/api/health/integrations"),
      ]);
      setDot("dot-db", health.status === "healthy" ? "ok" : "err");

      const ch = integrations.integrations || integrations.channels || integrations || {};
      const vapiOk = ch.vapi?.configured || ch.vapi?.status === "ok" || ch.vapi?.connected;
      const waOk = ch.whatsapp?.configured || ch.whatsapp?.meta_token_set || ch.whatsapp?.twilio_whatsapp_number_set || ch.whatsapp?.status === "ok";
      const mailOk = ch.email?.configured || ch.email?.resend_configured || ch.email?.smtp_configured || ch.mail?.configured;
      const calOk = ch.calendar?.connected || ch.google_calendar?.connected;

      setDot("dot-vapi", vapiOk ? "ok" : "warn");
      setDot("dot-whatsapp", waOk ? "ok" : "warn");
      setDot("dot-email", mailOk ? "ok" : "warn");
      setDot("dot-calendar", calOk ? "ok" : "warn");

      // Check Telnyx number status
      apiJson("/api/testing/telnyx", { method: "POST", body: JSON.stringify({ tenant_id: TENANT_ID }) })
        .then((t) => setDot("dot-telnyx", t.status === "success" ? "ok" : "warn"))
        .catch(() => setDot("dot-telnyx", "warn"));
    } catch {
      setDot("dot-db", "err");
    }
  }

  // Load Dashboard Data
  async function loadDashboard() {
    try {
      const [apptsRes, schedRes] = await Promise.all([
        apiJson(`/admin/appointments?tenant_id=${TENANT_ID}`),
        apiJson(`/api/schedule/availability?tenant_id=${TENANT_ID}`),
      ]);

      allAppointments = apptsRes.appointments || apptsRes.items || (Array.isArray(apptsRes) ? apptsRes : []);
      const confirmed = allAppointments.filter((a) => (a.status || "confirmed").toLowerCase() !== "cancelled");

      $("kpiTotal").textContent = allAppointments.length;
      $("kpiConfirmed").textContent = confirmed.length;

      const metrics = schedRes.metrics || {};
      $("kpiOpenSlots").textContent = metrics.open_slots ?? "—";
      $("kpiOccupancy").textContent = `${metrics.occupancy_rate || "0%"} occupancy`;
      $("kpiStylists").textContent = metrics.active_stylists ?? (schedRes.stylists?.length || 4);

      renderAppointments();
      renderStylistsAndSlots(schedRes);
      $("lastSyncedLabel").textContent = `Synced ${new Date().toLocaleTimeString()}`;
    } catch (err) {
      $("appointmentsBody").innerHTML = `<tr><td colspan="5" class="muted">Could not load appointments: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderAppointments() {
    const q = ($("searchBookings").value || "").trim().toLowerCase();
    const statusFilter = $("filterStatus").value;

    const filtered = allAppointments.filter((a) => {
      const st = (a.status || "confirmed").toLowerCase();
      if (statusFilter !== "all" && st !== statusFilter) return false;
      if (!q) return true;
      const hay = `${a.caller_name || ""} ${a.caller_phone || ""} ${a.caller_email || ""} ${a.service_name || ""} ${a.stylist_name || ""} ${a.booking_id || ""}`.toLowerCase();
      return hay.includes(q);
    });

    if (!filtered.length) {
      $("appointmentsBody").innerHTML = `<tr><td colspan="5" class="muted">No appointments match your filter.</td></tr>`;
      return;
    }

    $("appointmentsBody").innerHTML = filtered.slice(0, 30).map((a) => {
      const st = (a.status || "confirmed").toLowerCase();
      const badgeClass = st === "cancelled" ? "badge-err" : "badge-ok";
      const dt = a.appointment_datetime ? a.appointment_datetime.replace("T", " ").slice(0, 16) : "—";
      const bid = a.booking_id || a.id;
      return `
        <tr>
          <td>
            <strong>${escapeHtml(a.caller_name || "Guest")}</strong>
            <div class="muted">${escapeHtml(a.caller_phone || "")}</div>
            ${a.caller_email ? `<div class="muted">${escapeHtml(a.caller_email)}</div>` : ""}
          </td>
          <td>
            <div>${escapeHtml(a.service_name || "Salon Service")}</div>
            <div class="muted">with ${escapeHtml(a.stylist_name || "Stylist")}</div>
          </td>
          <td>
            <div>${escapeHtml(dt)}</div>
            <div class="muted">#${escapeHtml(bid)}</div>
          </td>
          <td>
            <span class="badge ${badgeClass}">${escapeHtml(st)}</span>
            <div style="margin-top:4px;">
              <a class="link" href="/api/calendar/add/${encodeURIComponent(bid)}" target="_blank" rel="noopener">Calendar Sync ↗</a>
            </div>
          </td>
          <td>
            ${st !== "cancelled"
              ? `<button class="btn btn-sm btn-danger" onclick="window.cancelBooking('${escapeHtml(bid)}')">Cancel</button>`
              : `<span class="muted">—</span>`}
          </td>
        </tr>
      `;
    }).join("");
  }

  function renderStylistsAndSlots(schedRes) {
    const stylists = schedRes.stylists || [];
    $("stylistList").innerHTML = stylists.map((s) => `
      <div class="stylist-row">
        <div>
          <strong>${escapeHtml(s.avatar || "✨")} ${escapeHtml(s.name)}</strong>
          <div class="muted">${escapeHtml(s.role || "Specialist")}</div>
        </div>
        <span class="badge badge-ok">Available</span>
      </div>
    `).join("");

    const hours = schedRes.hours || ["09:00 AM", "10:30 AM", "12:00 PM", "01:30 PM", "03:00 PM", "04:30 PM"];
    $("slotChips").innerHTML = hours.map((h) => `
      <button type="button" class="slot-chip" data-time="${escapeHtml(h)}">${escapeHtml(h)}</button>
    `).join("");

    document.querySelectorAll(".slot-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        const timeStr = chip.dataset.time;
        const d = new Date();
        d.setDate(d.getDate() + 1);
        const [hm, ampm] = timeStr.split(" ");
        let [hr, min] = hm.split(":").map(Number);
        if (ampm === "PM" && hr !== 12) hr += 12;
        if (ampm === "AM" && hr === 12) hr = 0;
        const pad = (n) => String(n).padStart(2, "0");
        $("bookDatetime").value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hr)}:${pad(min)}`;
        switchTab("booking");
      });
    });
  }

  window.cancelBooking = async (bookingId) => {
    if (!confirm(`Cancel booking #${bookingId}? This will also remove it from Google Calendar.`)) return;
    try {
      await apiJson("/api/appointments/cancel", {
        method: "POST",
        body: JSON.stringify({ booking_id: bookingId, tenant_id: TENANT_ID }),
      });
      await loadDashboard();
    } catch (err) {
      alert("Cancel failed: " + err.message);
    }
  };

  $("searchBookings").addEventListener("input", renderAppointments);
  $("filterStatus").addEventListener("change", renderAppointments);
  $("refreshAllBtn").addEventListener("click", () => {
    loadIntegrationsHealth();
    loadDashboard();
  });

  // Booking Form
  $("bookingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $("bookSubmitBtn");
    const out = $("bookingResult");
    btn.disabled = true;
    btn.textContent = "Booking & Syncing...";
    out.innerHTML = "";

    try {
      const dtVal = $("bookDatetime").value;
      const isoDt = dtVal.length === 16 ? `${dtVal}:00` : dtVal;
      const payload = {
        caller_name: $("bookName").value.trim(),
        caller_phone: $("bookPhone").value.trim(),
        caller_email: $("bookEmail").value.trim(),
        service_name: $("bookService").value,
        stylist_name: $("bookStylist").value,
        appointment_datetime: isoDt,
        notes: $("bookNotes").value.trim(),
        tenant_id: TENANT_ID,
      };
      const res = await apiJson("/api/appointments/book", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      const b = res.booking || {};
      const bid = b.booking_id || "confirmed";
      out.innerHTML = `
        <div class="result-banner ok">
          <strong>Booking Confirmed (#${escapeHtml(bid)})</strong><br/>
          Synced to Database &amp; Google Calendar. WhatsApp &amp; Email confirmations dispatched.<br/>
          <a class="link" href="/api/calendar/add/${encodeURIComponent(bid)}" target="_blank" rel="noopener">Open Add-to-Calendar Page ↗</a>
        </div>
      `;
      $("bookingForm").reset();
      setDefaultBookingTime();
      loadDashboard();
    } catch (err) {
      out.innerHTML = `<div class="result-banner err">Booking failed: ${escapeHtml(err.message)}</div>`;
    } finally {
      btn.disabled = false;
      btn.textContent = "Confirm & Sync Booking";
    }
  });

  // Web Testing Lab: Vapi Voice Call
  function appendVoiceLog(line) {
    const box = $("vapiTranscriptLog");
    if (box.textContent.startsWith("Voice call transcript")) box.textContent = "";
    box.textContent += `[${new Date().toLocaleTimeString()}] ${line}\n`;
    box.scrollTop = box.scrollHeight;
  }

  async function initVapiConfig() {
    try {
      vapiConfig = await apiJson("/api/voice/vapi-config");
      const hasSdk = typeof window.Vapi !== "undefined" || typeof window.vapiSDK !== "undefined";
      if (vapiConfig.sdkLoaded && hasSdk) {
        $("vapiReadyBadge").textContent = "Vapi Ready";
        $("vapiReadyBadge").className = "badge badge-ok";
      } else {
        $("vapiReadyBadge").textContent = "Key Configured";
      }
    } catch {
      $("vapiReadyBadge").textContent = "Unavailable";
      $("vapiReadyBadge").className = "badge badge-err";
    }
  }

  $("startCallBtn").addEventListener("click", async () => {
    if (!vapiConfig) await initVapiConfig();
    const VapiCtor = window.Vapi || (window.vapiSDK && window.vapiSDK.default) || window.VapiWeb;
    if (!VapiCtor || !vapiConfig?.publicKey) {
      appendVoiceLog("Vapi Web SDK or Public Key not loaded.");
      return;
    }

    const selected = $("vapiAssistantSelect").value;
    const isSquad = selected === "squad";
    const squadId = vapiConfig.squadId || vapiConfig.assistants?.squad;
    const assistantId = vapiConfig.assistants?.[selected] || vapiConfig.assistantId;
    try {
      vapiClient = new VapiCtor(vapiConfig.publicKey);
      $("startCallBtn").disabled = true;
      $("endCallBtn").disabled = false;
      $("vapiCallStatus").textContent = isSquad ? "Connecting to 6-Agent Squad..." : "Connecting microphone...";
      appendVoiceLog(
        isSquad
          ? `Starting Squad call (${squadId}) — Alvira will handle booking & warm-transfer across all 6 specialists...`
          : `Starting call with ${selected} (${assistantId})...`
      );

      vapiClient.on("call-start", () => {
        $("vapiCallStatus").textContent = isSquad ? "Connected (Squad Active)" : "Connected — Speak now";
        appendVoiceLog("Call started.");
      });
      vapiClient.on("call-end", () => {
        $("vapiCallStatus").textContent = "Call ended";
        $("startCallBtn").disabled = false;
        $("endCallBtn").disabled = true;
        appendVoiceLog("Call ended.");
      });
      vapiClient.on("message", (msg) => {
        if (msg?.type === "transcript" && msg.transcriptType === "final") {
          appendVoiceLog(`${msg.role || "speaker"}: ${msg.transcript}`);
        } else if (msg?.type === "transfer-destination-request" || msg?.type === "assistant-request" || msg?.type === "transfer-update") {
          const targetName = msg?.destination?.assistantName || msg?.assistant?.name || "next specialist";
          $("vapiCallStatus").textContent = `Transferred → ${targetName}`;
          appendVoiceLog(`🔄 Real-time Squad transfer → ${targetName}`);
        }
      });
      vapiClient.on("error", (err) => {
        appendVoiceLog(`Error: ${err?.message || JSON.stringify(err)}`);
        $("vapiCallStatus").textContent = "Error";
        $("startCallBtn").disabled = false;
        $("endCallBtn").disabled = true;
      });

      if (isSquad && squadId) {
        await vapiClient.start(undefined, undefined, squadId);
      } else {
        await vapiClient.start(assistantId);
      }
    } catch (err) {
      appendVoiceLog(`Failed to start: ${err.message}`);
      $("startCallBtn").disabled = false;
      $("endCallBtn").disabled = true;
    }
  });

  $("endCallBtn").addEventListener("click", () => {
    if (vapiClient) {
      vapiClient.stop();
      $("vapiCallStatus").textContent = "Disconnected";
      $("startCallBtn").disabled = false;
      $("endCallBtn").disabled = true;
    }
  });

  // Web Testing Lab: Webhook Simulator
  async function runWebhookTest(toolName, args) {
    const log = $("webhookSimLog");
    log.textContent = `Calling /webhook/vapi-tools (${toolName})...`;
    const t0 = performance.now();
    try {
      const res = await apiJson("/webhook/vapi-tools", {
        method: "POST",
        body: JSON.stringify({
          message: {
            type: "tool-calls",
            toolCalls: [{ id: "web_test_1", function: { name: toolName, arguments: args } }],
          },
        }),
      });
      const ms = Math.round(performance.now() - t0);
      log.textContent = `Latency: ${ms}ms\n` + JSON.stringify(res, null, 2);
    } catch (err) {
      log.textContent = `Error: ${err.message}`;
    }
  }

  $("simAvailBtn").addEventListener("click", () => {
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    runWebhookTest("check_availability", { date: tomorrow, service: "Haircut" });
  });

  $("simLookupBtn").addEventListener("click", () => {
    runWebhookTest("lookup_appointment", { phone: "+14155550123" });
  });

  $("simHealthBtn").addEventListener("click", async () => {
    const log = $("webhookSimLog");
    log.textContent = "Probing /api/health/integrations...";
    const t0 = performance.now();
    try {
      const res = await apiJson("/api/health/integrations");
      const ms = Math.round(performance.now() - t0);
      log.textContent = `Latency: ${ms}ms\n` + JSON.stringify(res, null, 2);
    } catch (err) {
      log.textContent = `Error: ${err.message}`;
    }
  });

  // WhatsApp & Email Test Forms
  $("waTestForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const out = $("waTestResult");
    out.innerHTML = `<div class="result-banner">Sending WhatsApp test...</div>`;
    try {
      const res = await apiJson("/api/testing/whatsapp", {
        method: "POST",
        body: JSON.stringify({
          caller_phone: $("waTestPhone").value.trim(),
          message: $("waTestMsg").value.trim(),
          tenant_id: TENANT_ID,
        }),
      });
      out.innerHTML = `<div class="result-banner ok">WhatsApp Response: <code>${escapeHtml(JSON.stringify(res))}</code></div>`;
    } catch (err) {
      out.innerHTML = `<div class="result-banner err">WhatsApp Test Failed: ${escapeHtml(err.message)}</div>`;
    }
  });

  $("emailTestForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const out = $("emailTestResult");
    out.innerHTML = `<div class="result-banner">Sending Email test...</div>`;
    try {
      const res = await apiJson("/api/testing/email", {
        method: "POST",
        body: JSON.stringify({
          email: $("emailTestTo").value.trim(),
          message: $("emailTestMsg").value.trim(),
          tenant_id: TENANT_ID,
        }),
      });
      out.innerHTML = `<div class="result-banner ok">Email Response: <code>${escapeHtml(JSON.stringify(res))}</code></div>`;
    } catch (err) {
      out.innerHTML = `<div class="result-banner err">Email Test Failed: ${escapeHtml(err.message)}</div>`;
    }
  });

  $("telnyxTestForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const out = $("telnyxTestResult");
    out.innerHTML = `<div class="result-banner">Checking Telnyx number connection...</div>`;
    try {
      const res = await apiJson("/api/testing/telnyx", {
        method: "POST",
        body: JSON.stringify({
          to_phone: $("telnyxTestPhone").value.trim(),
          message: $("telnyxTestMsg").value.trim(),
          tenant_id: TENANT_ID,
        }),
      });
      const cls = res.status === "success" ? "ok" : "err";
      out.innerHTML = `<div class="result-banner ${cls}">Telnyx Response: <code>${escapeHtml(JSON.stringify(res))}</code></div>`;
    } catch (err) {
      out.innerHTML = `<div class="result-banner err">Telnyx Test Failed: ${escapeHtml(err.message)}</div>`;
    }
  });

  // Ops, Monitoring, Eval, Campaigns & Board
  async function loadOpsOverview() {
    try {
      const data = await apiJson(`/api/testing/ops-overview?tenant_id=${TENANT_ID}`);
      const m = data.monitoring || {};
      $("opsCalls").textContent = m.total_calls ?? 0;
      $("opsAvgDur").textContent = `${m.avg_duration_sec ?? 0}s`;
      $("opsStructured").textContent = m.structured_output_count ?? 0;
      $("opsSquadTools").textContent = `${m.squad_members ?? 6} / ${m.active_tools ?? 13}`;

      const cols = [
        { key: "confirmed", label: "Confirmed" },
        { key: "reminded_24h", label: "24h Reminded" },
        { key: "reminded_3h", label: "3h Reminded" },
        { key: "feedback_6h", label: "6h Feedback" },
      ];
      const board = data.board || {};
      $("opsBoardGrid").innerHTML = cols.map((c) => {
        const items = board[c.key] || [];
        return `
          <div class="board-col">
            <div class="board-col-head">
              <span>${c.label}</span>
              <span class="badge badge-gold">${items.length}</span>
            </div>
            ${items.length
              ? items.slice(0, 5).map((a) => `
                  <div class="board-item">
                    <strong>${escapeHtml(a.caller_name || "Guest")}</strong>
                    <div class="muted">${escapeHtml(a.service_name || "Service")}</div>
                    <div class="muted">${escapeHtml((a.start_time || a.appointment_datetime || "").slice(0, 16).replace("T", " "))}</div>
                  </div>
                `).join("")
              : `<div class="muted">No items</div>`}
          </div>
        `;
      }).join("");

      const camps = data.campaigns || [];
      $("opsCampaignList").innerHTML = camps.map((c) => `
        <div class="stylist-row">
          <div>
            <strong>${escapeHtml(c.name)}</strong>
            <div class="muted">${escapeHtml((c.channels || []).join(" · "))}</div>
          </div>
          <span class="badge badge-ok">${c.sent ?? 0} sent</span>
        </div>
      `).join("");
    } catch (err) {
      $("opsBoardGrid").innerHTML = `<div class="muted">Ops load error: ${escapeHtml(err.message)}</div>`;
    }
  }

  $("refreshOpsBtn")?.addEventListener("click", loadOpsOverview);

  $("runEvalBtn")?.addEventListener("click", async () => {
    const log = $("opsEvalLog");
    log.textContent = "Running live Eval suite...";
    try {
      const res = await apiJson(`/api/testing/ops-eval?tenant_id=${TENANT_ID}`, { method: "POST" });
      log.textContent = `Score: ${res.score} (${res.pass_rate}%)\n` + JSON.stringify(res.cases, null, 2);
    } catch (err) {
      log.textContent = `Eval failed: ${err.message}`;
    }
  });

  $("runCampaignBtn")?.addEventListener("click", async () => {
    const out = $("opsCampaignResult");
    out.innerHTML = `<div class="result-banner">Running 24h / 3h / 6h campaign cycle...</div>`;
    try {
      const res = await apiJson("/api/testing/ops-run-reminders", { method: "POST" });
      out.innerHTML = `<div class="result-banner ok">Cycle complete (${res.latency_ms}ms): <code>${escapeHtml(JSON.stringify(res.stats))}</code></div>`;
      loadOpsOverview();
    } catch (err) {
      out.innerHTML = `<div class="result-banner err">Cycle failed: ${escapeHtml(err.message)}</div>`;
    }
  });

  // Boot
  setDefaultBookingTime();
  loadIntegrationsHealth();
  loadDashboard();
  loadOpsOverview();
  initVapiConfig();
  setInterval(loadDashboard, 15000);
})();
