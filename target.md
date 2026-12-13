# OmniVoice — Product Requirements (Target)

> Multi-tenant B2B, all-in-one platform: AI agents, voice agents, CRM, ERP, marketing, and sales.

## Current status
- Clerk login and sign-up work correctly.

## Global rules
- **White-label everything.** Customers must never see the names "Telnyx" or "Vapi", or any underlying vendor. Use neutral wording such as "Connect a number" and "Voice agents".
- **Multi-tenant.** Each business owner gets an isolated workspace linked to our centralized data.
- **Central control.** Every owner website, voice agent, phone number, and login runs under OmniVoice's main hosting, main voice-AI account, main telephony account, and main Clerk instance, provisioned per tenant like OmniVoice itself and fully white-labelled.
- **Plug and play / fully managed.** Business owners focus solely on running their business while OmniVoice handles all setup, infrastructure, overhead, maintenance, and issue resolution end to end.
- **Priority #1:** fix the Enterprise Suite render failure before anything else.

## Post-login features

### 1. Theme
- Add dark mode and light mode with a toggle.

### 2. Launch Builder (website builder)
- Ask the customer what kind of business and website they want.
- Show 10–15 template samples. The customer picks one and the site is generated instantly.
- Offer to connect a domain. Guide the customer to Namecheap to sign in and grant access, then connect the domain automatically.
- Save the customer's card for smooth one-click payments (Stripe Connect / Link-style saved card).

### 3. Phone number setup (hidden provider)
- If the customer already has a number (e.g. a US number), guide them to connect it.
- Otherwise, show 3–4 available numbers from the backend by region (US, UK, Australia, Europe, others). The customer picks one, and we buy it from our master account and assign it to them.
- A top-up or active plan is required before buying.
- Plans:
  - Standard
  - Premium
  - Advanced/Custom
- Plans are usage-based (hours/minutes), with self-serve top-up and a visible remaining balance.

### 4. Voice agent squad (hidden provider)
- The customer chooses how many agents to create (3, 4, 5, 6, …) and gives each a name, role, and detailed instructions.
- AI refines the instructions.
- The customer can test agents in real time in the browser.
- Build the squad, then connect website + domain + phone number + voice agents in one go. This completes the Launch Builder.

### 5. AI Agents
- List every agent the customer has created and what each one does.
- Let customers create custom specialized agents (sales, CRM, business, etc.) and assign them tasks.

### 6. Phone Numbers
- One provider only (hidden).
- The customer tops up, browses available numbers, and buys.

### 7. Call Logs (critical, must work 100%)
- Import all call records and details.
- Playable recordings.
- Per-call insights: potential, positive, and customer report.

### 8. Conversations: unified social inbox (core business feature)
- Connect Facebook, Instagram, LinkedIn, Twitter/X, and other platforms into one inbox.
- The owner can reply to anyone from one place, or assign a customizable per-channel AI reply agent (e.g. a Facebook reply agent) to answer on their behalf.

### 9. CRM
- Per-customer view: messages per platform, talk time, and call logs.
- AI-generated customer analysis reports.
- Tags: potential, discount-eligible, difficult, etc., plus future business opportunities.
- Each business owner gets a dedicated Antigravity agent/host that can oversee the workspace.
- A Claude agent writes customer insights into the CRM.

### 10. Feedback
- Analyze all funnel and social messages and mark customers as active, inactive, hot, warm, or cold.
- Show:
  - Conversation quality
  - Positive sentiment
  - Needs-attention items
  - Feedback history
  - AI call samples

### 11. Customer Care
- Customers can file complaints about the AI voice agent or services.
- After a service, prompt the customer for a review and aggregate all reviews.
- AI (Claude / Antigravity / Gemini / Codex) identifies complaining vs. satisfied customers and scores each customer.

### 12. Customer Portal
- Payments, profit, response time, booking confirmations, and booking management.

### 13. Analytics (Power BI-style)
- Profitability and total costs
- Per-call cost
- Booking source attribution
- Top-performing social channels
- Growth opportunities

### 14. Team Management
- Invite team members (3–4+) and assign roles.
- Pin tasks and assignments to members, with email notifications.

### 15. Marketing (very important)
- Connect all social accounts.
- Post on the owner's behalf, with scheduling and bulk posting.
- Design tool / banner studio.
- Content generation, cold email, analytics, and lead generation.

### 16. Kanban (Jira-style)
- A full team view of to-do, in-progress, and done work.

### 17. Whiteboard & Notes
- Drawing, planning, and meeting notes, shareable to meetings.

### 18. AI Execution / Automation
- Automations such as good-morning WhatsApp messages to all customers.
- CRM workflows via Zapier or GoHighLevel, with setup guidance.

### 19. Enterprise Suite (EMERGENCY)
- It currently fails to render. Fix this first.
- Then add revenue collection and enterprise business insights. More guidance will follow after the fix.

### 20. Credits & Top-up
- Top-up options, discounts, and a platform fee.
- A detailed breakdown of minutes used, cost, and platform.

### 21. API Keys
- Customers probably don't need API keys. Advise whether any use case needs them and for what purpose.

### 22. Subscription & Billing
- Switch between Standard, Advanced, and Premium plans.
- Use a real, fully working payment gateway.

### 23. Support
- Email support routed to an assigned support agent.
- A 24/7 real-time AI support agent with handoff to a human on request.

### 24. Settings
- Connect Facebook, Instagram, WhatsApp, LinkedIn, Twitter/X, etc., granting full access.

## Additional requirements

### 25. Agent Brain (new section)
- Owners upload business PDFs, call logs, marketing data, call data, and social message data.
- Voice agents and other agents are trained and personalized from this data.
- A personalized Claude agent keeps this knowledge as persistent memory and skills.
- Agents can reply to the business owner's customers using this knowledge.

### 26. Business owner's customer-facing website
- Full Clerk auth (including social logins) and a database linked to our centralized data.
- See sections 30–31 for hosting, subdomains, and shared memory.
- The AI voice receptionist addresses customers by name and gives personalized responses.
- If anyone leaves their number on the website or social pages and asks for a call, the AI calls them.
- Inbound and outbound calls must feel fully human (voice squad + telephony + Claude agent).
- Calls recall the customer's previous booking history and past response analysis.

### 27. Owner payments
- A payment connection so owners can take advance-booking payments from their own customers.

### 28. Positioning
- A multi-tenant B2B all-in-one solution: AI agents, voice agents, CRM, ERP, marketing, and sales.

### 29. AI Account Connections (Claude / Codex / Antigravity)
- Owners can connect their own Claude, Codex, and Antigravity accounts using their email address.
- Connected agents work inside the owner's workspace and share its memory (see 31).
- Connected Claude and Codex agents access workspace resources and actions through the OmniVoice MCP server (see 33).

### 30. Owner Websites: Hosting, Subdomains & Central Provisioning
- Every website an owner creates gets Clerk login and sign-up for its visitors.
- Each site is production-ready like OmniVoice itself and can acquire and manage its own users.
- If the owner has not bought a domain, the site is published at `business_name.omnivoice.chat`.
- Industry-standard features on every site: user interaction, call tracking, a "Call me" button, and polished UI and animations.
- All sites are hosted and provisioned centrally (main hosting, voice-AI, telephony, and Clerk accounts). Vendors stay hidden.

### 31. Real-time Shared Memory & Customer Recall
- Voice agents and connected Claude / Codex / Antigravity agents share one memory per tenant, updated in real time as new input arrives (calls, chats, social messages, uploads).
- Every agent recalls each customer's name, details, and previous history (bookings, calls, messages) and personalizes responses.

### 32. Personal Agent (Jarvis-style) & WhatsApp Business Ops
- Each business owner gets a Jarvis-style Personal Agent (powered by Claude / Codex via the OmniVoice MCP server) sharing all workspace resources: website, CRM, call logs, Agent Brain memory, bookings, sales, and omnichannel conversations.
- WhatsApp operations channel: owners receive every key business operation update on WhatsApp and can message their Personal Agent directly on WhatsApp (e.g. "How many sales happened today?") for instant answers, live metrics, and summaries.
- Outbound customer messaging: the Personal Agent (Claude / Codex) can send messages to any customer's phone from the phone number the business owner purchased.
- Separate number identification & routing: strictly distinguish the business owner's personal phone number chatting with their Personal Agent from customer phone numbers chatting with the business owner's purchased phone number (route owner -> Personal Agent; route customers -> customer-facing agents and CRM inbox).
- Plug and play: works out of the box with zero technical overhead—owners focus on their business while OmniVoice handles all setup and issue resolution.

### 33. OmniVoice MCP Server
- Expose a built-in OmniVoice MCP server so Claude, Codex, and Antigravity agents (including each owner's Personal Agent) connect directly to tenant-scoped workspace data and tools (website, CRM, call logs, Agent Brain memory, bookings, sales, and customer messaging).
- Enforce strict multi-tenant isolation and white-label abstraction across all MCP resources and tool calls (underlying providers remain hidden).
